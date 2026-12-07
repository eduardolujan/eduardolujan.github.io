---
title: "Una checklist de producción para servicios Spring Boot 3"
description: "Configuración que falla rápido, apagado ordenado, Actuator y tracing, errores con ProblemDetail, timeouts, trampas de JPA e hilos virtuales: los defaults que conviene fijar antes de producción."
pubDate: 2026-11-30
lang: es
tags: ["Spring Boot", "Java", "Software Architecture"]
draft: false
---

## Configuración que se niega a arrancar

Quiero que un servicio muera al arrancar si falta una propiedad. Esa es la idea. Una demo lee `@Value("${orders.url}")` en seis beans y arranca con cinco a null. El fallo aparece en la primera petición. Agrupa los ajustes en un record de `@ConfigurationProperties`, valídalo y el error llega antes de abrir el puerto.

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

`@ConfigurationPropertiesScan` lo recoge. Un `@Value` disperso pierde agrupación y fuente única de verdad.

Los perfiles cubren diferencias estructurales: un cliente simulado en local, uno real en el resto. Los secretos van en variables de entorno o en un árbol montado con `spring.config.import=optional:configtree:/etc/orders/`. Las variables de entorno ganan al YAML del perfil, que gana a `application.yml`.

## Drenar conexiones sin perder peticiones

`server.shutdown=graceful` hace que el conector deje de aceptar trabajo y espera a las peticiones en vuelo, hasta `spring.lifecycle.timeout-per-shutdown-phase` (30 segundos por defecto). Solo sirve si el tráfico deja de llegar antes. Readiness debe fallar antes del drenaje. Ese orden es el truco.

Kubernetes saca el pod de los endpoints, pero el cambio tarda segundos en llegar a cada proxy. Un `preStop` con un sleep de cinco a diez segundos cubre el hueco. Pon `terminationGracePeriodSeconds` por encima del sleep más el timeout de apagado, o el kubelet manda `SIGKILL` a mitad del drenaje.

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

Readiness puede incluir la base. Liveness no. Mantenlos separados. Un parpadeo no debe reiniciar todos los pods. Si lo inviertes, una caída corta es un crash loop.

## Lo que la guardia necesita de verdad

Health es para el orquestador; las métricas y las trazas, para quien está despierto. Expón lo necesario, mantén `show-details: never` y pon la gestión en su propio puerto.

`http.server.requests` es el primer timer que configuro. Los histogramas de percentiles hacen calculable el p99 entre instancias; los buckets SLO permiten alertar por encima de 300ms. Un p99 que sube con media plana es una cola o un pool saturado.

Micrometer Tracing con OpenTelemetry o Brave propaga `traceparent` de W3C por defecto. Muestrea poco y propaga el contexto a clientes HTTP y productores. Pon `traceId` y `spanId` en el MDC; Boot 3.4 emite JSON con `logging.structured.format.console=ecs`.

Un filtro acepta `X-Request-Id` o genera uno, lo mete en el MDC, lo devuelve y lo limpia en `finally`. Si no, un hilo reutilizado arrastra la identidad anterior.

### Síntoma, causa, primera mirada

| Síntoma | Causa probable | Qué mirar primero |
|---|---|---|
| Peticiones colgadas a ráfagas | Sin timeout de lectura | p99 de `http.client.requests` |
| 503 en cada despliegue | Readiness cambia tarde | `server.shutdown` |
| Pool agotado | Pools × réplicas por encima del límite | Hikari `active`, `pending` |
| Latencia sube, CPU baja | Inanición o contención | `hikaricp.connections.pending` |
| Pedidos duplicados al reintentar | POST sin idempotencia | Log por clave |
| 500 con logs vacíos | Excepción tragada | `traceId` |

## Los errores también son API

`ProblemDetail` de RFC 9457 da a los clientes una forma parseable. Activa `spring.mvc.problemdetails.enabled=true` para las excepciones del framework y maneja tú las de dominio. Registra el stack trace; no lo devuelvas nunca. El cuerpo lleva un `code` estable y el identificador de correlación.

`code` es el contrato. Los mensajes se reescriben y los clientes que cambian según la prosa se rompen en silencio. Mapea los fallos de validación a una lista de campos. Todo lo inesperado es un 500 opaco; quien llama no puede hacer nada con las tripas.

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

Los tipos `urn:problem:` sustituyen a tu catálogo. Los clientes usan `code`.

## Toda llamada HTTP necesita un plazo

Un `RestTemplate` sin límites es una caída esperando. Los defaults del JDK no traen timeout de conexión ni de lectura; un downstream atascado retiene un hilo, luego el pool, luego el servicio. El timeout de conexión va en los cientos bajos de milisegundos. El de lectura sale del p99, no del SLA.

Usa un cliente con pool —Apache HttpClient 5, el `HttpClient` del JDK o Reactor Netty— con topes totales y por ruta.

Reintenta solo operaciones idempotentes, y solo ante errores de conexión, 5xx y 429. Backoff exponencial con jitter; sin jitter todas las instancias reintentan a la vez. Limita los intentos al plazo restante. Un circuit breaker hace fallar rápido a una dependencia enferma; las sondas half-open deciden cuándo volver.

```mermaid
flowchart LR
  C[Cliente] --> F["Filtro: traceparent, X-Request-Id, plazo"]
  F --> CT["Controller: Bean Validation"]
  CT --> S["Servicio: límite transaccional"]
  S --> R["Repositorio: EntityGraph, batch"]
  S --> H["Cliente HTTP: conexión 300 ms, lectura 2 s, reintento x2 con jitter"]
  H --> CB{"Circuit breaker"}
  CB -->|cerrado| D[API externa]
  CB -->|abierto| E[Fallo rápido: 503]
  R --> DB[(PostgreSQL)]
```

## JPA esconde tus peores consultas

`spring.jpa.open-in-view=false` primero. El default mantiene un `EntityManager` y una conexión toda la petición, esconde N+1 y convierte el renderizado lento en presión sobre el pool.

N+1 es un problema de número de consultas. Activa `hibernate.generate_statistics` en tests o un proxy que cuente consultas y verifica el número. Uso `@EntityGraph` para asociaciones fijas; un fetch join es mejor cuando filtras por la tabla unida. Nunca hagas fetch join de dos colecciones. Nunca pagines un fetch join de colección. Hibernate pagina en memoria.

Para escrituras, `hibernate.jdbc.batch_size` alrededor de 50 con `order_inserts` y `order_updates`; en MySQL añade `rewriteBatchedStatements=true`. `IDENTITY` desactiva el batching en silencio; usa una secuencia con optimizador agrupado.

Hikari se dimensiona con aritmética: conexiones ≈ transacciones concurrentes × retención ÷ latencia objetivo. Diez o veinte por instancia bastan; los hilos superan las conexiones porque las retenciones son cortas. Treinta pods × treinta conexiones son novecientas que la base no aceptó. `connection-timeout` cerca de un segundo hace fallar rápido la saturación.

## Los hilos virtuales no son un presupuesto de concurrencia

`spring.threads.virtual.enabled=true` en Java 21 da un hilo virtual por petición y elimina el techo de hilos de plataforma. No elimina el pool de conexiones ni el límite del downstream. Diez mil esperando por diez conexiones es la misma cola con pilas más baratas.

El pinning es la primera trampa. Un hilo virtual bloqueado en `synchronized` o en una llamada nativa fija su hilo portador; suficientes hilos fijados atascan el scheduler. Prefiere `ReentrantLock` y prueba con `-Djdk.tracePinnedThreads=full`. La segunda es `ThreadLocal`: cada hilo virtual lleva su mapa, y las cachés guardadas ahí se multiplican.

Mantén un pool acotado para trabajo CPU-bound o un driver que bloquea en nativo, y pon un bulkhead delante de lo frágil. Los hilos virtuales abaratan la espera, no hacen infinito al downstream.

## Claves de caché y de idempotencia

Una clave de caché es un esquema. Incluye tenant, id de recurso, versión y cada parámetro que cambie la respuesta. Normaliza y ordena antes de hashear. Sin tenant, la clave es una fuga entre tenants.

Los TTL salen de cuánto puede envejecer el dato, no de lo que esperas que tarde la llamada. Añade jitter. Protege las claves calientes con un lock por clave, el `refreshAfterWrite` de Caffeine o expiración temprana probabilística.

Para POST, acepta una `Idempotency-Key`, guárdala bajo una restricción única con un hash del cuerpo y la respuesta, y reproduce esa respuesta. Reutilizarla con otro payload es un bug del cliente; recházalo. Un marcador in-flight hace que el duplicado espere o reciba un 409.

## Probar las costuras, no los mocks

`@WebMvcTest` cubre el contrato HTTP: estado, content type, `ProblemDetail`, validación. `@DataJpaTest` cubre consultas contra el motor real con Testcontainers. H2 miente sobre locking, operadores JSON y secuencias. `@ServiceConnection` elimina el cableado.

No mockees lo que posees. Mockear un repositorio demuestra que el mock se comporta, no que el SQL lo haga. Sustituye solo la frontera que no controlas, con WireMock o MockWebServer, y mantén un `@SpringBootTest` con contenedores para los caminos críticos.

## Qué haría después

Empieza por la configuración validada y `open-in-view=false`; ambas eliminan clases enteras de fallos a las 3 de la mañana. Después pon timeouts en cada cliente: la diferencia entre una dependencia lenta y una caída.

Antes del primer despliegue, demuestra que el apagado ordenado, `preStop` y grupos separados de readiness y liveness funcionan juntos. Activa histogramas de p99, `traceparent` y logs JSON.

Después, mide. Tamaños de pool, TTL de caché e hilos virtuales son decisiones de ajuste. Nada de esto se adivina.
