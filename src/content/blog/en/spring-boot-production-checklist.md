---
title: "A production checklist for Spring Boot 3 services"
description: "Config that fails fast, graceful shutdown, Actuator and tracing, ProblemDetail errors, timeouts, JPA traps and virtual threads — the defaults worth setting before production."
pubDate: 2026-11-30
lang: en
tags: ["Spring Boot", "Java", "Software Architecture"]
draft: false
---

## Configuration that refuses to start

A service should die at startup when a property is missing. That is the whole point. A demo reads `@Value("${orders.url}")` in six beans and boots with five of them null. The failure lands on the first request. Group settings into a `@ConfigurationProperties` record, validate it, and the error arrives before the port opens.

```java
@ConfigurationProperties(prefix = "orders.client")
@Validated
public record OrdersClientProperties(
        @NotNull URI baseUrl,
        @NotNull @DurationMin(millis = 100) Duration connectTimeout,
        @NotNull @DurationMin(millis = 100) Duration readTimeout,
        @Min(0) @Max(5) int maxRetries,
        @NotEmpty List<@NotBlank String> allowedHosts) {
}
```

`@ConfigurationPropertiesScan` picks it up. Constructor binding means no setters and no half-initialised bean. Scattered `@Value` loses grouping and a single source of truth.

Profiles are for structural differences: a stub client locally, a real one elsewhere. Secrets go in environment variables or a mounted config tree via `spring.config.import=optional:configtree:/etc/orders/`. Environment variables beat profile YAML, which beats `application.yml`.

## Draining connections without dropping requests

`server.shutdown=graceful` stops the connector accepting new work and waits for in-flight requests, up to `spring.lifecycle.timeout-per-shutdown-phase` (30 seconds by default). It only helps if traffic stops arriving first. Readiness must fail before the drain starts. That ordering is the trick.

Kubernetes removes a terminating pod from endpoints, but the update takes seconds to reach every proxy. A `preStop` sleep of five to ten seconds covers the gap. Set `terminationGracePeriodSeconds` higher than that sleep plus the shutdown timeout, or the kubelet sends `SIGKILL` mid-drain.

```yaml
server:
  shutdown: graceful

spring:
  application:
    name: orders
  lifecycle:
    timeout-per-shutdown-phase: 25s
  threads:
    virtual:
      enabled: true

management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,prometheus
  endpoint:
    health:
      show-details: never
      probes:
        enabled: true
      group:
        readiness:
          include: readinessState,db
        liveness:
          include: livenessState,ping
  metrics:
    distribution:
      percentiles-histogram:
        http.server.requests: true
      slo:
        http.server.requests: 100ms,300ms,1s
  tracing:
    sampling:
      probability: 0.1
```

Readiness may include the database. Liveness must not. Keep them separate. A database blip should not restart every pod. Get that backwards and a short outage becomes a crash loop.

## What the pager actually needs

Health is for the orchestrator. Metrics and traces are for whoever is awake. Expose only what you need, keep `show-details: never`, and put management on its own port.

`http.server.requests` is the first timer I configure. Percentile histograms make p99 computable across instances; SLO buckets make it cheap to alert on the share above 300ms. A flat mean with a rising p99 is a queue or a saturated pool.

Micrometer Tracing with an OpenTelemetry or Brave bridge propagates W3C `traceparent` by default. Sample sparsely and propagate context into HTTP clients and message producers. Put `traceId` and `spanId` in the MDC; Boot 3.4 emits JSON with `logging.structured.format.console=ecs`.

A filter accepts `X-Request-Id` or generates one, puts it in the MDC, echoes it and clears it in `finally`. Otherwise a reused thread carries the previous caller's identity into the next request.

### Symptom, cause, first look

| Symptom | Likely cause | First thing to check |
|---|---|---|
| Requests hang in bursts | No read timeout downstream | `http.client.requests` p99 |
| 503s on deploy | Readiness flips late | Pod events, `server.shutdown` |
| Pool exhausted | Pools × replicas above the limit | Hikari `active`, `pending` |
| Latency up, CPU low | Pool starvation or contention | `hikaricp.connections.pending` |
| Duplicate orders on retry | POST without an idempotency key | Log by key |
| 500s with empty logs | Exception swallowed | Error counter, `traceId` |

## Errors are an API too

RFC 9457 `ProblemDetail` gives clients a parseable shape. Enable `spring.mvc.problemdetails.enabled=true` for framework exceptions, then handle domain exceptions yourself. Log the stack trace; never return it. The body carries a stable `code` and the correlation ID.

`code` is the contract. Messages get reworded, and clients that switch on prose break quietly. Map validation failures to a field list, not one concatenated string. Everything unexpected becomes an opaque 500; the caller cannot act on the internals anyway.

```java
@RestControllerAdvice
class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(OrderNotFoundException.class)
    ProblemDetail notFound(OrderNotFoundException ex) {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Order not found");
        problem.setType(URI.create("urn:problem:order-not-found"));
        problem.setTitle("Order not found");
        problem.setProperty("code", "ORDER_NOT_FOUND");
        return problem;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ProblemDetail invalid(MethodArgumentNotValidException ex) {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Request validation failed");
        problem.setType(URI.create("urn:problem:validation-failed"));
        problem.setProperty("code", "VALIDATION_FAILED");
        problem.setProperty("errors", ex.getBindingResult().getFieldErrors().stream()
                .map(f -> Map.of("field", f.getField(), "message", f.getDefaultMessage()))
                .toList());
        return problem;
    }

    @ExceptionHandler(Exception.class)
    ProblemDetail unexpected(Exception ex) {
        log.error("Unhandled request failure", ex);
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "Internal error");
        problem.setType(URI.create("urn:problem:internal"));
        problem.setProperty("code", "INTERNAL_ERROR");
        return problem;
    }
}
```

The `urn:problem:` types stand in for your catalogue. Clients key on `code`. Keep the catch-all as a backstop and assert the JSON shape.

## Every HTTP call needs a deadline

An unbounded `RestTemplate` is an outage waiting to happen. The JDK defaults are no connect or read timeout, so one stalled downstream holds a request thread, then the pool, then the service. Connect timeouts belong in the low hundreds of milliseconds. Read timeouts come from the downstream's measured p99, not its advertised SLA.

Use a pooled client — Apache HttpClient 5, the JDK `HttpClient` or Reactor Netty — with caps on total and per-route connections. Unbounded is not a strategy.

Retry idempotent operations only, and only on connection errors, 5xx and 429. Use exponential backoff with jitter, because without jitter every instance retries in lockstep. Cap attempts inside the caller's remaining deadline, since a retry that outlives the deadline just multiplies load on a service that is already struggling. A circuit breaker fails a sick dependency fast; half-open probes decide when to return.

```mermaid
flowchart LR
  C[Client] --> F["Filter: traceparent, X-Request-Id, deadline"]
  F --> CT["Controller: Bean Validation"]
  CT --> S["Service: transaction boundary"]
  S --> R["Repository: EntityGraph, batch"]
  S --> H["HTTP client: connect 300 ms, read 2 s, retry x2 with jitter"]
  H --> CB{"Circuit breaker"}
  CB -->|closed| D[Downstream API]
  CB -->|open| E[Fail fast: 503]
  R --> DB[(PostgreSQL)]
```

## JPA will hide your worst queries

Set `spring.jpa.open-in-view=false` first. The default holds an `EntityManager` and a connection for the whole request, hiding N+1 queries and turning slow rendering into pool pressure.

N+1 is a query-count problem. Enable `hibernate.generate_statistics` in tests or attach a counting datasource proxy, then assert counts on the endpoints that matter. My default is `@EntityGraph` for a fixed set of associations; a fetch join is better when filtering on the joined table. Never fetch-join two collections. Never paginate a collection fetch join. Hibernate paginates in memory.

For writes, set `hibernate.jdbc.batch_size` around 50 with `order_inserts` and `order_updates`; on MySQL add `rewriteBatchedStatements=true`. `IDENTITY` generation disables batching silently, so use a sequence with a pooled optimiser.

Hikari sizing is arithmetic: connections ≈ concurrent transactions × hold time ÷ target latency. Ten to twenty per instance is enough; threads can outnumber connections because holds are short. Thirty pods × thirty connections is nine hundred connections the database did not agree to. `connection-timeout` near one second makes saturation fail fast.

## Virtual threads are not a concurrency budget

`spring.threads.virtual.enabled=true` on Java 21 gives each request a virtual thread and removes the platform-thread ceiling. It removes neither the connection pool nor the downstream rate limit. Ten thousand waiting on ten connections is the same queue with cheaper stacks.

Pinning is the first trap. A virtual thread that blocks in `synchronized` or a native call pins its carrier; enough pinned threads stall the scheduler. Prefer `ReentrantLock`, and test with `-Djdk.tracePinnedThreads=full`. `ThreadLocal` is the second: each virtual thread carries its own map, so caches held there multiply with concurrency. MDC lives in a `ThreadLocal` too.

Keep a bounded platform pool when work is CPU-bound or a driver blocks in native code. Put a bulkhead in front of anything fragile. Virtual threads make waiting cheap, not the downstream infinite.

## Cache keys and idempotency keys

A cache key is a schema. Include tenant, resource id, version and every parameter that changes the answer. Normalise case and sort collections before hashing. A key without the tenant is a cross-tenant leak.

TTLs come from how stale the data may be, not how long you hope the call takes. Jitter the expiry. Protect hot keys with a per-key lock, Caffeine's `refreshAfterWrite` or probabilistic early expiration.

For POST, accept an `Idempotency-Key`, store it under a unique constraint with a body hash and response, then replay that response. Reusing a key with a different payload is a client bug. Reject it. An in-flight marker makes a concurrent duplicate wait or receive a 409.

## Test the seams, not the mocks

`@WebMvcTest` covers the HTTP contract: status, content type, `ProblemDetail` fields, validation messages. `@DataJpaTest` covers queries against the real engine through Testcontainers. H2 lies about locking, JSON operators and sequences. `@ServiceConnection` removes the property plumbing.

Do not mock what you own. Mocking a repository proves the mocks behave, not the SQL. Stub only the boundary you do not control, with WireMock or MockWebServer, and keep one `@SpringBootTest` with containers for critical paths.

## What I'd do next

Start with validated configuration and `open-in-view=false`; both remove whole classes of 3 a.m. failures. Then put timeouts on every client, which is the difference between a slow dependency and an outage.

Before the first deploy, prove that graceful shutdown, the preStop sleep and separate readiness and liveness groups work together. Turn on p99 histograms, `traceparent` propagation and JSON logs with a correlation ID.

After that, measure. Pool sizes, cache TTLs and virtual threads are tuning decisions. Nothing here is guesswork.
