---
title: "Spring Boot 4: what software architects need to know"
description: "An architectural read of Spring Boot 4 and Spring Framework 7: baselines, modularisation, null-safety contracts, API versioning, observability, native images and a safe upgrade sequence."
pubDate: 2026-12-10T09:00:00Z
lang: en
tags: ["Spring Boot", "Java", "Software Architecture"]
draft: false
---

I've done enough Spring Boot upgrades to have a reflex: bump the parent, fix the imports, run the tests. Spring Boot 4 is not that kind of upgrade. It changes the shape of the platform, not just its version numbers, and most of the interesting decisions are architectural. The 4.0 line went GA in November 2025 on top of Spring Framework 7.0; by the time I write this, the 4.x line has moved on to 4.2, so I'll distinguish what arrived in 4.0 from what has been refined since.

## Baselines are a decision, not a detail

The headline is easy to misread. Spring Boot 4 supports Java 25 as the latest LTS, but the baseline is still Java 17. That matters: you can adopt Boot 4 without moving your runtime. Jakarta EE 11 is a harder constraint. Servlet 6.1 means Tomcat 11 or Jetty 12.1, JPA 3.2 comes with Hibernate 7.x, and Bean Validation 3.1 comes with Hibernate Validator 9. If your platform pins an older application server, that pin is now your upgrade blocker, not the Spring version. GraalVM native-image users need 25 or later.

I would put these in different buckets. Java 17 is a non-event for teams already on 17 or 21. Jakarta EE 11 is a platform coordination task. GraalVM 25 is a build-toolchain task.

## Modularisation changes the classpath contract

The most consequential change is that `spring-boot-autoconfigure` is no longer a monolith. Spring Boot 4 splits its auto-configuration into focused modules, one per technology, with matching starters and test starters. In 3.5 that jar had grown to roughly 2 MiB; the 4.0 arrangement is `spring-boot-<technology>` modules with root packages under `org.springframework.boot.<technology>`.

The surface looks like renamed dependencies; the semantics are bigger. The classpath is now an explicit statement of intent. In Boot 3, adding Flyway to the classpath was enough to get Flyway auto-configuration. In Boot 4, if the Flyway module is not there, nothing happens and nothing complains. That silent failure mode belongs in every upgrade runbook.

It also changes how platform teams should think about shared libraries. The Spring team explicitly discourages supporting Boot 3 and Boot 4 in the same starter artefact, and I agree with the reasoning: package names and module boundaries moved. If you maintain an internal starter, you likely need a 3.x line and a 4.x line, and you should decide that before the first application upgrades.

## Null-safety becomes part of the contract

JSpecify is easy to dismiss as annotation housekeeping. I think that's a mistake. The Spring codebase is now annotated with JSpecify, and the framework's nullness is expressed at type-use level: `@Nullable` on the type, `@NullMarked` at package level, and precise nullness for generics, arrays and varargs. Spring itself checks consistency with NullAway in its build.

```java
private @Nullable String fileEncoding;

public @Nullable String buildMessage(@Nullable String message,
                                     @Nullable Throwable cause) {
    // ...
}
```

Nullability now shows up in IDE inspections, Kotlin compilation and static analysis. A `@Nullable` return type tells you to handle absence, and Kotlin will treat it as nullable. Upgrading can surface compile errors that are real contract mismatches, not noise. My recommendation is to enable a null checker on your own code before you upgrade, so you can separate "Spring changed a contract" from "my code was already wrong". JSpecify annotations are not inherited when you override a method, so you have to copy the contract deliberately.

## API evolution moves into the framework

Two features here matter more than they look. The first is first-class API versioning in Spring MVC and WebFlux. You can declare a version on `@RequestMapping` and its specialisations, configure how versions are resolved (path, header, query parameter, media type), define a baseline like `1.2+` for endpoints that haven't changed, and attach deprecation hints. On the client side, `RestClient`, `WebClient` and HTTP interface clients can insert the version, and the test clients understand it too.

The second is the HTTP service client registry. `@HttpExchange` interfaces have existed since Spring Framework 6, but wiring each proxy was repetitive. Spring Framework 7 adds grouped registration through `@ImportHttpServices`, a registry of proxies, and per-group client configuration. Spring Boot 4 auto-configures it, with properties such as `spring.http.serviceclient.<group>.base-url`.

Together, these shift API evolution from a wiki convention to a framework concern. If you own several services, I would standardise the version strategy now, before every team invents its own header.

While I'm on the HTTP story: `RestTemplate` is on its way out. It was deprecated in the documentation in 7.0, is planned to be formally `@Deprecated` in 7.1, and is scheduled for removal in 8.0. `RestClient` is the replacement for the imperative stack. I would not start a new service on `RestTemplate` in 2026.

RFC 9457 support is not new in 4.0; `ProblemDetail`, `ErrorResponse` and `ResponseEntityExceptionHandler` have been around since Framework 6. What has changed is the edges: Boot has `spring.mvc.problemdetails.enabled` for built-in exception handling, and in the 7.1/4.2 line Spring MVC can optionally render unhandled exceptions as problem details and no longer sets the `instance` field to the request path automatically. If you already return `ProblemDetail`, keep it; this is a review item, not a redesign.

## Observability: OTLP, not a version number

I have seen "Micrometer 2" in upgrade notes, so let me be precise: Spring Boot 4.0 ships Micrometer 1.16 and Micrometer Tracing 1.6, and the 4.2 line ships Micrometer 1.18 and Tracing 1.8. Micrometer 2 is not what you are upgrading to. Don't build a migration plan around it.

The real change is the OpenTelemetry starter. Spring Boot 4 adds `spring-boot-starter-opentelemetry`, which brings the dependencies to export metrics and traces over OTLP and auto-configures the OpenTelemetry SDK. The architectural advice is boring and correct: keep instrumenting with Micrometer Observation, and treat the backend as an OTLP endpoint rather than a vendor SDK. Logs over OTLP are supported by the infrastructure, though Boot does not install a Logback or Log4j2 appender for you out of the box.

## GraalVM and removals

Native image support is real but conditional. Spring Framework 7 moved to GraalVM's unified "exact reachability metadata" format and raised the native-image baseline to 25. Resource hints now use glob patterns, and registering a type hint implies introspection of its members. If you maintain custom `RuntimeHints`, rebuild early and re-check them; this is the kind of change that passes CI on the JVM and fails at native build time.

On removals, the ones that will bite are Undertow (not Servlet 6.1 compatible, so support is dropped), `javax.annotation` and `javax.inject` annotations, the old path-matching options, OkHttp 3, and `ListenableFuture`. `spring-jcl` is gone in favour of Apache Commons Logging 1.3.0. Jackson 2 still works but is deprecated in favour of Jackson 3, which moves to the `tools.jackson` packages. `HttpHeaders` no longer implements `MultiValueMap`, which is a genuine source-level break.

## Upgrade sequencing

My sequencing:

```mermaid
flowchart TD
    A[Spring Boot 3.x] --> B[Latest 3.5.x, remove deprecations]
    B --> C{Java 17+ and Servlet 6.1 container?}
    C -->|No| D[Fix platform baselines first]
    C -->|Yes| E[Boot 4.0 with classic starters]
    E --> F[Fix imports, properties, tests]
    F --> G[Switch to modular starters]
    G --> H[Jackson 3 and JSpecify clean-up]
    H --> I[Boot 4.1 or 4.2]
```

Get to the latest 3.5.x first and clear deprecation warnings; Spring recommends it and it makes the diff smaller. Then add `spring-boot-starter-classic` and `spring-boot-starter-test-classic` to get a Boot-3-like classpath, fix imports and properties, and only then move to modular starters. The properties migrator helps with renamed configuration, but treat it as a diagnostic tool and remove it afterwards.

Two sequencing risks need owners. Jackson 3 is one: custom serialisers, `ObjectMapper` assumptions and module registration all change, and the Jackson 2 compatibility module is a stop-gap rather than a destination. The other is your test suite: test auto-configuration is modular too, and `@SpringBootTest` no longer brings MockMvc support implicitly.

## What changed, why it matters, what to do

| What changed | Why it matters | Action |
| --- | --- | --- |
| Auto-configuration split into modules | Classpath becomes an explicit contract; missing modules fail silently | Use technology starters; classic starters only as a bridge |
| JSpecify null-safety | Nullability is now part of the API contract | Enable a null checker; fix Kotlin breaks deliberately |
| Jakarta EE 11 / Servlet 6.1 | Container baseline moved | Verify Tomcat 11 or Jetty 12.1; drop Undertow |
| Jackson 3 | Package and configuration migration | Port serialisers; keep Jackson 2 only temporarily |
| API versioning and HTTP service clients | API evolution becomes a framework concern | Pick one version strategy and client model |
| OpenTelemetry starter and OTLP | Export path is standardised | Instrument with Micrometer Observation; do not chase Micrometer 2 |
| GraalVM 25 and new metadata | Native build toolchain and hints change | Rebuild native images early; review custom hints |

## What I would do

If you are on 3.5, start now with a single low-risk service. Not because the upgrade is hard, but because the failure modes are quiet: a missing module, a changed null contract, a Jackson mapper that no longer registers. One service gives you the real list of work, and then you can decide whether your platform team owns a shared 4.x starter or each team repeats the same fixes. I would also keep the Boot upgrade separate from a Java 25 move; the baseline is 17, and one change at a time keeps the diff readable.

## References

- Spring Boot 4.0.0 available now: https://spring.io/blog/2025/11/20/spring-boot-4-0-0-available-now/
- Spring Framework 7.0 General Availability: https://spring.io/blog/2025/11/13/spring-framework-7-0-general-availability/
- Spring Boot 4.0 Migration Guide: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide
- Spring Boot 4.0 Release Notes: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Release-Notes
- Spring Framework 7.0 Release Notes: https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-7.0-Release-Notes
- Modularizing Spring Boot: https://spring.io/blog/2025/10/28/modularizing-spring-boot/
- Null-safe applications with Spring Boot 4: https://spring.io/blog/2025/11/12/null-safe-applications-with-spring-boot-4/
- Null-safety reference: https://docs.spring.io/spring-framework/reference/core/null-safety.html
- API Versioning in Spring: https://spring.io/blog/2025/09/16/api-versioning-in-spring/
- HTTP Service Client Enhancements: https://spring.io/blog/2025/09/23/http-service-client-enhancements
- The state of HTTP clients in Spring: https://spring.io/blog/2025/09/30/the-state-of-http-clients-in-spring/
- OpenTelemetry with Spring Boot: https://spring.io/blog/2025/11/18/opentelemetry-with-spring-boot/
- Spring Boot 4.1 Release Notes: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.1-Release-Notes
- Spring Boot 4.2 Release Notes: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes
