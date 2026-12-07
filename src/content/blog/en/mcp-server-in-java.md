---
title: "Building a production-ready MCP server in Java"
description: "The Model Context Protocol from a Java server's perspective: the current spec revision, the official SDK and Spring AI, and the operational details most tutorials skip."
pubDate: 2026-12-12T09:00:00Z
lang: en
tags: ["Java", "MCP", "Software Architecture"]
draft: false
---

## MCP is a contract, not an agent framework

The first time I read the Model Context Protocol specification I expected a framework. What I found was closer to a language server: a JSON-RPC 2.0 contract for exposing tools, resources and prompts to a model host, with a transport underneath. Contracts survive hype cycles; frameworks do not.

The current revision is 2026-07-28, and it breaks with what most people have deployed. It removes the `initialize` handshake and sessions: every request carries its protocol version and client capabilities, and the server is stateless. The SDK also implements the 2025-11-25 revision and earlier ones, so it ships both generations side by side as "modern" and "legacy". Legacy is not deprecated here. You choose per client, not per fashion.

## What travels on the wire

Every MCP message is JSON-RPC 2.0, UTF-8 encoded. Requests carry an id, responses match it, notifications do not. Servers expose tools (functions the model can call), resources (context addressed by URI) and prompts (user-invoked templates). Clients expose capabilities too, though the set has shrunk: elicitation remains in 2026-07-28, while sampling, roots and logging are deprecated.

Capability negotiation is where the eras diverge. In the legacy protocol the client sends `initialize` with its capabilities, the server answers with its own and a version, and the client confirms with `notifications/initialized`. The modern revision has no handshake: each request carries `_meta` with the version and client capabilities, and the client learns what the server offers from `server/discover`.

Two transports matter. stdio launches the server as a subprocess and exchanges newline-delimited JSON over stdin and stdout; stdout must contain only protocol messages, so logs go to stderr. Streamable HTTP posts each message to one endpoint and answers with JSON or a request-scoped SSE stream. The old HTTP+SSE transport is deprecated. In the modern revision Streamable HTTP is POST-only and stateless; the legacy revision keeps sessions and can hold a GET stream open.

| Concern | stdio | Streamable HTTP |
| --- | --- | --- |
| Who starts the server | The client, as a subprocess | Independently, in a container |
| Identity | OS user and process environment | OAuth 2.1 access token |
| Scaling | One process per client | Many clients, horizontal |
| Protocol output | stdout; logs on stderr | HTTP body or SSE stream |
| Best fit | Local developer tools | Multi-tenant services |

Authorisation is optional in the protocol and non-negotiable in production. For HTTP, the 2026-07-28 spec defines OAuth 2.1: the MCP server is a resource server, must publish Protected Resource Metadata (RFC 9728) and must validate that tokens were issued for it, using resource indicators (RFC 8707). Client ID Metadata Documents are the preferred registration mechanism; Dynamic Client Registration is deprecated but retained for compatibility. A 401 or 403 should carry a `WWW-Authenticate` challenge with `resource_metadata` and, where possible, the required `scope`. stdio servers sit outside the OAuth flow; they take credentials from the environment.

## The Java stack that exists today

The official Java SDK lives under `io.modelcontextprotocol.sdk`. The convenience artefact is `mcp`, which bundles `mcp-core` with Jackson 3 serialisation; `mcp-bom` manages versions. The current release is 2.2.0, and it requires Java 17 or later. It is maintained in collaboration with Spring AI, so the two ecosystems move together.

In 2.2.0 the legacy server API is in `io.modelcontextprotocol.server`; the modern one is in `io.modelcontextprotocol.modern.server`. The modern API arrived in 2.2.0 and may change in minor releases until 3.0. Broad client compatibility today points to the legacy server; a new stateless service for 2026-07-28 clients points to the modern one.

Spring AI wraps the same SDK with Boot starters and annotations. `spring-ai-starter-mcp-server` covers stdio; `-webmvc` and `-webflux` add HTTP, selected with `spring.ai.mcp.server.protocol` (`STREAMABLE`, `STATELESS`, `MODERN` or the deprecated `SSE`). Spring AI 2.0.0 shipped with SDK 2.0.0 and the 2025-11-25 specification. The 2.1 line adds the 2026-07-28 modern server; 2.1.0-RC2 was current when I checked. Use the plain SDK for a standalone server with a small surface; use Spring AI when you already run Spring and want `@McpTool` methods and dependency injection.

## A minimal server

This is the legacy API on SDK 2.2.0, the stable one. Imports are omitted; server types are in `io.modelcontextprotocol.server`, protocol types in `io.modelcontextprotocol.spec`, and JSON helpers in `io.modelcontextprotocol.json`.

```java
public final class InventoryServer {

    public static void main(String[] args) {
        var schema = Map.of(
                "type", "object",
                "properties", Map.of(
                        "sku", Map.of("type", "string",
                                "description", "Stock keeping unit, for example SKU-1042")),
                "required", List.of("sku"));

        var stockTool = SyncToolSpecification.builder()
                .tool(Tool.builder("check_stock", schema)
                        .description("Returns available units for a SKU. Read-only.")
                        .build())
                .callHandler((exchange, request) -> {
                    String sku = (String) request.arguments().get("sku");
                    if (!sku.matches("[A-Z0-9-]{3,32}")) {
                        return CallToolResult.builder()
                                .content(List.of(new McpSchema.TextContent("Invalid SKU format.")))
                                .isError(true)
                                .build();
                    }
                    return CallToolResult.builder()
                            .content(List.of(new McpSchema.TextContent(
                                    "Available units: " + inventory.available(sku))))
                            .build();
                })
                .build();

        McpSyncServer server = McpServer.sync(
                        new StdioServerTransportProvider(McpJsonDefaults.getMapper()))
                .serverInfo("inventory-server", "1.0.0")
                .capabilities(ServerCapabilities.builder().tools(false).build())
                .tools(stockTool)
                .build();

        Runtime.getRuntime().addShutdownHook(new Thread(server::close));
    }
}
```

`tools(false)` advertises the tools capability without list-changed notifications, correct for a fixed catalogue. The description is the model's only instruction for choosing the tool, so write it like an API contract, not like a comment. The SDK validates arguments against `inputSchema` before the handler runs and rejects malformed schemas at build time.

## Production is mostly about what the model may do

```mermaid
sequenceDiagram
    participant H as Host and model
    participant C as MCP client
    participant S as MCP server
    participant D as Downstream system
    H->>C: check_stock(SKU-1042)
    C->>S: tools/call
    S->>S: authenticate, authorise, validate
    S->>D: parameterised query, timeout, bulkhead
    D-->>S: result
    S-->>C: CallToolResult
    C-->>H: result as untrusted data
```

**Validate below the schema.** JSON Schema proves shape, not sense. A string matching `[A-Z0-9-]{3,32}` can still be another tenant's identifier or an injection payload. Re-check ownership, allow-list parameters, use parameterised SQL, canonicalise paths and cap request size. Declare an `outputSchema` for structured results; the SDK checks it, and a mismatch is a bug worth failing loudly.

**Enforce least privilege in the handler.** Tool filters shape `tools/list`, and the documentation is blunt that a hidden tool called by name still executes. `readOnlyHint` is a hint to the client, not access control. Give each tool the narrowest downstream credential that can do its job, and check authorisation again inside the handler.

**Bound every wait.** Set the server request timeout, then make every downstream call shorter than it. Propagate cancellation when a client closes the stream or sends `notifications/cancelled`. For writes, require an idempotency key stored under a unique constraint, or a retry after a timeout becomes a duplicate order.

**Rate-limit the principal, not the endpoint.** Shared buckets starve. Limit per authenticated subject and per tool, weight expensive tools more, cap concurrency with a bulkhead, and return a retry hint. The model will retry; make refusal cheap.

**Treat sessions as plumbing.** A legacy `Mcp-Session-Id` is not an identity. Bind session state to the principal, expire it, and use sticky routing or a shared store across instances; the stateless transport avoids all of this. In the modern revision there are no protocol sessions. If you mint a state handle, make it unguessable and key stored state by `<user>:<handle>`. The SDK's `requestState` is HMAC-sealed, but sealing is not single-use; enforce that yourself.

**Assume tool metadata and output are hostile input.** Tool poisoning hides instructions in descriptions, schemas or annotations; indirect injection hides them in results. Keep descriptions factual, never put model-directed instructions in them, sign releases and treat definition changes as new trust decisions. As an operator, pin definitions by hash, re-consent on change, isolate high-privilege tools and require human approval for destructive actions. Schema-valid text can still contain an instruction. The durable defence is that the model never holds authority: your code authorises each action.

**Handle secrets like credentials.** stdio servers read them from the environment, never argv where the process list exposes them. HTTP servers validate token audience and never pass a client token through to a downstream API. Never put a secret in a description or a tool result; both are shown to the model.

**Instrument the tool, not just the request.** On stdio, stdout is sacred; log structured JSON to stderr. Emit per-tool metrics: calls, latency, errors, validation failures, rate-limit rejections. Trace handlers with Micrometer or OpenTelemetry, propagate `traceparent` over HTTP, and put a correlation id in MDC. Do not log arguments or results by default.

**Test with the Inspector, then below it.** `npx @modelcontextprotocol/inspector` offers a web UI, a TUI and a `--cli` mode that scripts well in CI. Use it to see what your server advertises and returns. Then write unit tests for handlers and one integration test with a real client over stdio; the Inspector will not catch a schema you broke in a refactor.

**Deploy for the transport.** A stdio server is a shaded jar with clean stdout and a shutdown hook. An HTTP server needs a servlet container with async support, a gateway that terminates TLS and handles OAuth, Origin and Host validation (the SDK validator is opt-in), and localhost binding when local. Expose readiness, drain gracefully, close the transport.

## What I would do first

Start with one narrow, read-only tool and the Inspector. Add the schema, handler checks, a timeout and a metric. Then decide whether you need sessions at all. Most Java MCP servers I would design are stateless HTTP services behind an OAuth gateway, with stdio reserved for local tooling. The protocol is small. The hard part around it is ordinary distributed-systems work: authenticate, authorise, bound, observe, and never let the model be the last line of defence.

## References

- [Model Context Protocol specification, revision 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28)
- [MCP transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)
- [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [MCP security best practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
- [MCP Java SDK documentation](https://java.sdk.modelcontextprotocol.io/)
- [MCP Java SDK source and releases](https://github.com/modelcontextprotocol/java-sdk)
- [Spring AI MCP overview](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-overview.html)
- [Spring AI MCP server boot starters](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-server-boot-starter-docs.html)
- [OWASP MCP security cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html)
- [OWASP: MCP tool poisoning](https://owasp.org/www-community/attacks/MCP_Tool_Poisoning)
