---
title: "Construir un servidor MCP listo para producción en Java"
description: "El Model Context Protocol desde el punto de vista de un servidor Java: la revisión actual del estándar, el SDK oficial y Spring AI, y los detalles operativos que la mayoría de tutoriales omite."
pubDate: 2026-12-12T09:00:00Z
lang: es
tags: ["Java", "MCP", "Software Architecture"]
draft: false
---

## MCP es un contrato, no un framework de agentes

La primera vez que leí la especificación del Model Context Protocol esperaba un framework. Encontré algo más cercano a un language server: un contrato JSON-RPC 2.0 para exponer tools, resources y prompts a un host de modelos, con transporte debajo. Los contratos sobreviven a las modas. Los frameworks no.

La revisión actual es 2026-07-28 y rompe con lo que la mayoría tiene desplegado. Elimina el handshake `initialize` y las sesiones: cada petición lleva su versión de protocolo y las capacidades del cliente, y el servidor es stateless. El SDK también implementa la revisión 2025-11-25 y anteriores, así que publica ambas generaciones en paralelo como "modern" y "legacy". Legacy no es obsoleto. Se elige por cliente, no por moda.

## Qué viaja por el cable

Todo mensaje MCP es JSON-RPC 2.0 codificado en UTF-8. Las peticiones llevan un id, las respuestas lo replican y las notificaciones no. Los servidores exponen tools (funciones que el modelo puede invocar), resources (contexto direccionable por URI) y prompts (plantillas que invoca el usuario). Los clientes también exponen capacidades, aunque el conjunto se ha reducido: elicitation sigue en 2026-07-28; sampling, roots y logging están deprecados.

La negociación de capacidades es donde divergen las dos eras. En el protocolo legacy el cliente envía `initialize` con sus capacidades, el servidor responde con las suyas y una versión, y el cliente confirma con `notifications/initialized`. La revisión moderna no tiene handshake: cada petición lleva `_meta` con la versión y las capacidades del cliente, y el cliente descubre lo que ofrece el servidor con `server/discover`.

Importan dos transportes. stdio lanza el servidor como subproceso e intercambia JSON delimitado por líneas por stdin y stdout; stdout solo puede contener mensajes de protocolo, así que los logs van a stderr. Streamable HTTP envía cada mensaje a un único endpoint y responde con JSON o con un stream SSE asociado a la petición. El antiguo transporte HTTP+SSE está deprecado. En la revisión moderna, Streamable HTTP es solo POST y stateless. La legacy mantiene sesiones y puede dejar abierto un stream GET.

| Aspecto | stdio | Streamable HTTP |
| --- | --- | --- |
| Quién arranca el servidor | El cliente, como subproceso | Independiente, en un contenedor |
| Identidad | Usuario y entorno del proceso | Token de acceso OAuth 2.1 |
| Escalado | Un proceso por cliente | Muchos clientes, horizontal |
| Salida de protocolo | stdout; logs en stderr | Cuerpo HTTP o stream SSE |

La autorización es opcional en el protocolo e innegociable en producción. Para HTTP, la especificación 2026-07-28 define OAuth 2.1: el servidor MCP es un resource server, debe publicar Protected Resource Metadata (RFC 9728) y debe validar que los tokens se emitieron para él, usando resource indicators (RFC 8707). Los Client ID Metadata Documents son ahora el mecanismo de registro preferido; el Dynamic Client Registration está deprecado pero se mantiene por compatibilidad. Un 401 o 403 debería llevar `WWW-Authenticate` con `resource_metadata` y, si aplica, el `scope` requerido. Los servidores stdio quedan fuera del flujo OAuth; toman credenciales del entorno.

## El stack Java que existe hoy

El SDK oficial de Java vive bajo `io.modelcontextprotocol.sdk`. El artefacto cómodo es `mcp`, que empaqueta `mcp-core` con serialización Jackson 3; `mcp-bom` gestiona las versiones. La versión actual es 2.2.0 y requiere Java 17 o superior.

En 2.2.0 la API legacy del servidor está en `io.modelcontextprotocol.server`; la moderna, en `io.modelcontextprotocol.modern.server`. La API moderna llegó en 2.2.0 y aún puede cambiar en versiones menores hasta 3.0. La compatibilidad amplia apunta al servidor legacy; un servicio stateless nuevo para clientes 2026-07-28 apunta al moderno.

Spring AI envuelve el mismo SDK con starters de Boot y anotaciones. `spring-ai-starter-mcp-server` cubre stdio; `-webmvc` y `-webflux` añaden HTTP, seleccionado con `spring.ai.mcp.server.protocol` (`STREAMABLE`, `STATELESS`, `MODERN` o el deprecado `SSE`). Spring AI 2.0.0 salió con el SDK 2.0.0 y la especificación 2025-11-25. La línea 2.1 añade el servidor moderno 2026-07-28; 2.1.0-RC2 era la versión vigente cuando lo comprobé. Usa el SDK directo para un servidor autónomo y pequeño. Usa Spring AI si ya corres Spring y quieres `@McpTool` e inyección de dependencias.

## Un servidor mínimo

Esta es la API legacy sobre el SDK 2.2.0, la estable. Omito los imports; los tipos de servidor están en `io.modelcontextprotocol.server`, los de protocolo en `io.modelcontextprotocol.spec` y los helpers JSON en `io.modelcontextprotocol.json`.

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

`tools(false)` anuncia la capacidad de tools sin notificaciones de list-changed, lo correcto para un catálogo fijo. La descripción es la única instrucción del modelo para elegir la herramienta: escríbela como un contrato, no como un comentario. El SDK valida los argumentos contra `inputSchema` antes de ejecutar el handler. También rechaza esquemas mal formados al construir.

## Producción trata sobre todo de lo que el modelo puede hacer

```mermaid
sequenceDiagram
    participant H as Host y modelo
    participant C as Cliente MCP
    participant S as Servidor MCP
    participant D as Sistema downstream
    H->>C: check_stock(SKU-1042)
    C->>S: tools/call
    S->>S: autentica, autoriza, valida
    S->>D: consulta parametrizada, timeout, bulkhead
    D-->>S: resultado
    S-->>C: CallToolResult
    C-->>H: resultado como dato no confiable
```

**Valida por debajo del esquema.** JSON Schema demuestra forma, no sentido. Una cadena que cumple `[A-Z0-9-]{3,32}` puede seguir siendo el identificador de otro tenant o un payload de inyección. Recomprueba propiedad, listas permitidas, SQL parametrizado, rutas canónicas y límite de tamaño. Declara un `outputSchema` para resultados estructurados: el SDK lo comprueba, y un desajuste debe fallar ruidosamente.

**Aplica mínimo privilegio en el handler.** Los filtros de tools moldean `tools/list`, y la documentación es explícita: una herramienta oculta invocada por nombre se ejecuta igual. `readOnlyHint` es una pista para el cliente, no control de acceso. Da a cada herramienta la credencial downstream más estrecha posible y recomprueba la autorización en el handler.

**Acota toda espera.** Fija el request timeout del servidor y haz que cada llamada downstream sea más corta. Propaga la cancelación cuando el cliente cierre el stream. Para escrituras, exige una idempotency key guardada con restricción única. Si no, un reintento tras timeout se convierte en un pedido duplicado.

**Limita por principal, no por endpoint.** Limita por sujeto autenticado y por herramienta, pondera más las herramientas caras, acota la concurrencia con un bulkhead y devuelve una pista de reintento. El modelo reintentará. Que rechazar sea barato.

**Trata las sesiones como fontanería.** Un `Mcp-Session-Id` legacy no es una identidad. Vincula el estado al principal, expíralo y usa routing sticky o un almacén compartido. El transporte stateless evita todo esto. En la revisión moderna no hay sesiones de protocolo. Si emites un handle de estado, hazlo impredecible y guarda el estado como `<usuario>:<handle>`. El `requestState` del SDK va sellado con HMAC, pero el sellado no es de un solo uso. Impón eso tú.

**Asume que los metadatos y la salida de las tools son entrada hostil.** El tool poisoning esconde instrucciones en descripciones, esquemas o anotaciones; la inyección indirecta, en resultados. Mantén descripciones factuales, sin instrucciones dirigidas al modelo, firma las releases y trata cada cambio de definición como una nueva decisión de confianza. Como operador, fija definiciones por hash, vuelve a pedir consentimiento cuando cambien, aísla herramientas privilegiadas y exige aprobación humana para lo destructivo. La defensa duradera: el modelo nunca tiene la autoridad. Tu código autoriza cada acción.

**Trata los secretos como credenciales.** Los servidores stdio los leen del entorno, nunca de argv, donde la lista de procesos los expone. Los servidores HTTP validan la audiencia y nunca reenvían el token del cliente a una API downstream. Nunca pongas un secreto en una descripción o en el resultado de una tool; ambos se muestran al modelo.

**Instrumenta la tool, no solo la petición.** En stdio, stdout es sagrado. Escribe logs JSON estructurados en stderr. Emite métricas por herramienta: llamadas, latencia, errores, fallos de validación, rechazos por rate limit. Traza los handlers con Micrometer u OpenTelemetry, propaga `traceparent` por HTTP y pon un correlation id en el MDC. No registres argumentos ni resultados por defecto.

**Prueba con el Inspector y por debajo.** `npx @modelcontextprotocol/inspector` ofrece UI web, TUI y un modo `--cli` que se automatiza bien en CI. Luego escribe tests unitarios de los handlers y uno de integración con un cliente real por stdio; el Inspector no detectará un esquema que rompiste en un refactor.

**Despliega según el transporte.** Un servidor stdio es un jar con shade, stdout limpio y un shutdown hook. Un servidor HTTP necesita un contenedor servlet async, una pasarela que termine TLS y haga OAuth, validación de Origin y Host (opt-in en el SDK) y bind a localhost si es local. Expón readiness, drena y cierra el transporte.

## Qué haría primero

Empieza con una herramienta estrecha de solo lectura y el Inspector. Añade esquema, comprobaciones en el handler, timeout y métrica. Después decide si necesitas sesiones. La mayoría de servidores MCP en Java que diseñaría son servicios HTTP stateless detrás de una pasarela OAuth, con stdio reservado a herramientas locales. Lo difícil es lo de alrededor. Y eso es trabajo normal de sistemas distribuidos: autenticar, autorizar, acotar, observar y no dejar nunca que el modelo sea la última línea de defensa.

## References

- [Especificación MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28)
- [Transportes de MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)
- [Autorización en MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [Seguridad de MCP](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
- [SDK de Java para MCP](https://java.sdk.modelcontextprotocol.io/)
- [Código y releases del SDK](https://github.com/modelcontextprotocol/java-sdk)
- [Spring AI: MCP](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-overview.html)
- [Spring AI: starters de servidor](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-server-boot-starter-docs.html)
- [OWASP: seguridad de MCP](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html)
- [OWASP: tool poisoning](https://owasp.org/www-community/attacks/MCP_Tool_Poisoning)
