---
title: "Spring Boot 2.6 to 3.x: the migration nobody budgets for"
description: "Jakarta namespaces, Spring Security 6, Hibernate 6, renamed properties and Micrometer Tracing — a safe, staged upgrade path from Spring Boot 2.6 to 3.x."
pubDate: 2026-12-05
lang: en
tags: ["Spring Boot", "Java", "Migration"]
draft: false
---

## Java 17 is the entry ticket

Spring Boot 3 is not a minor bump. Spring Framework 6 puts the floor at Java 17, and the stack moves to Jakarta EE: Servlet 5.0 and Tomcat 10 on 3.0, Jakarta EE 10 and Servlet 6.0 from 3.1. No profile disables it. No compatibility module. `--release 11` compiles right up until a dependency hands the JVM a class file it refuses to load.

If the service still runs on Java 11, the first ticket is the JVM. I'd do that as its own change. Mixing the two makes every stack trace ambiguous.

## The namespace cut is the real work

The mechanical part is `javax.*` to `jakarta.*` across servlet, validation, persistence, annotation, mail, JMS and WebSocket. Same class names. Different package. The compiler catches most of it, which is the good news.

The bad news is what the compiler cannot see. A transitive jar compiled against `javax.persistence` still references that package at runtime. I've watched a dependency advertise Boot 3 support and ship a `javax`-based jar underneath. Release notes lie by omission. Start with `jdeps` or a `javax` grep over the classpath.

### OpenRewrite gets you a draft, not a merge

Run `org.openrewrite.java.spring.boot3.UpgradeSpringBoot_3_0` first. It bumps the parent, rewrites the namespace, updates the security DSL, migrates a lot of properties and fixes imports. Review the diff properly. The recipe is good, not omniscient.

What it cannot do is fix a binary dependency that still ships `javax` classes. Upgrade it, replace it, or run Eclipse Transformer over the jar at build time. The third works and hides the real problem. If you take that route, put an expiry date in the backlog.

## Do not jump straight to 3.0

2.6 → 3.0 in one commit gets you a long merge conflict and no idea which change broke the context. Go through 2.7: it deprecates what 3.0 removes and gives you a green baseline to diff against.

```mermaid
flowchart LR
  A[2.6.x<br/>javax.*] --> B[2.7.x<br/>last javax line]
  B --> C[2.7 + OpenRewrite<br/>draft Jakarta rewrite]
  C --> D[3.0.x<br/>Jakarta EE 9]
  D --> E[3.1+ / latest 3.x<br/>Jakarta EE 10]
  B -.->|properties-migrator| B
  D -.->|properties-migrator| D
```

Add `spring-boot-properties-migrator` for the duration. It logs renamed and removed properties, and the useful part is the list that is now silently ignored. Silent is worse than broken. Take it out before production.

While you are on 2.7, clear the deprecation warnings. Most of them are not cosmetic. They are the 3.0 removal list.

## Spring Security 6 will not compile, and that is fine

`WebSecurityConfigurerAdapter` is gone. No adapter, no `configure(HttpSecurity)` override. You declare a `SecurityFilterChain` bean and use the lambda DSL: `authorizeRequests` becomes `authorizeHttpRequests`, `antMatchers` and `mvcMatchers` become `requestMatchers`.

Before, on 2.6:

```java
@Configuration
@EnableWebSecurity
public class SecurityConfig extends WebSecurityConfigurerAdapter {
    @Override
    protected void configure(HttpSecurity http) throws Exception {
        http.authorizeRequests()
                .antMatchers("/public/**").permitAll()
                .anyRequest().authenticated()
            .and()
            .formLogin();
    }
}
```

After, on Security 6:

```java
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {
    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        return http
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/public/**").permitAll()
                        .anyRequest().authenticated())
                .formLogin(Customizer.withDefaults())
                .build();
    }
}
```

Two defaults bite. `authorizeHttpRequests` does not permit the `ERROR` dispatcher, so a failed request can turn into a 403 on the error page. Permitting `DispatcherType.ERROR` explicitly is usually the fix. CSRF stays on by default: correct for browser sessions, surprising for a JSON API. If you disable it, write down why.

Method security: `@EnableGlobalMethodSecurity(prePostEnabled = true)` becomes `@EnableMethodSecurity`, with defaults closer to what you wanted.

## Properties moved, and one matcher disappeared

`spring.redis.*` is now `spring.data.redis.*` in 3.0. Miss it and your Redis config is ignored without a stack trace. `spring.datasource.driver-class-name` is usually inferable from the URL now, so an old explicit value can mask a wrong driver choice. Actuator endpoint properties were consolidated too; the migrator finds what moved.

Then there is `spring.mvc.pathmatch.matching-strategy`. Do not set it back to `ant-path-matcher` to make an old pattern work, because MVC dropped that matcher in 3.0. Fix the pattern.

Trailing slashes are the client-facing trap. Framework 6 stopped matching `/orders/` to a mapping for `/orders` by default. You can opt back in with `PathMatchConfigurer#setUseTrailingSlashMatch(true)`, but I'd treat that as a shim and map the slash explicitly where needed.

| Change | Typical failure | Fix |
|---|---|---|
| `javax.*` to `jakarta.*` | `NoClassDefFoundError` from a transitive jar | Upgrade or replace it; Transformer only as a temporary bridge |
| Adapter removed | `WebSecurityConfigurerAdapter` will not compile | `SecurityFilterChain` bean and lambda DSL |
| `authorizeRequests` | Deprecated, then removed | `authorizeHttpRequests` and `requestMatchers` |
| `spring.redis.*` | Redis config silently ignored | `spring.data.redis.*` |
| Trailing-slash match | 404 on `/resource/` | Explicit mapping or opt-in trailing-slash match |
| Hibernate 6 implicit typing | Mapping or DDL changes at startup | Pin dialect and column types |

## Hibernate 6 changes behaviour, not just packages

This is the part I'd schedule last and test hardest. Dialect detection improved, so most projects can drop `spring.jpa.database-platform`. ID generation did not stay still: `GenerationType.AUTO` no longer behaves like the old table-based default on every database, and sequence-per-entity can appear where you expected something else. Pin the strategy.

The type system was reworked. `@Type` moved, and JSON or array columns now go through `@JdbcTypeCode`, for example `SqlTypes.JSON`. Timezone storage is explicit via `hibernate.timezone.default_storage`; pick `NORMALIZE_UTC` deliberately, because a legacy local-time column will shift. Query parsing is stricter. Implicit joins, positional parameters and reserved words that once parsed can now fail. Validate every named query at startup.

## Sleuth is gone; trace headers are a contract

Spring Cloud Sleuth is retired. Micrometer Tracing replaces it, with a bridge to Brave or OpenTelemetry. Use `micrometer-tracing-bridge-otel` and an OTLP exporter, or Brave if your backend speaks Zipkin. Keep W3C propagation so `traceparent` survives across services and proxies. A default B3 setup will change the header contract quietly, and downstream teams will notice before you do. Sampling is configuration: `management.tracing.sampling.probability`.

Log correlation keys changed with the library. If your log pattern hardcodes `X-B3-TraceId`, it is now wrong.

## Clients, tests, and the native image question

Boot 3.0 gave us `@HttpExchange` interfaces; 3.2 added `RestClient`. For new synchronous code I'd use `RestClient` with an `@HttpExchange` client and leave `WebClient` for reactive paths. `RestTemplate` is still there and still fine. Rewriting it because it feels old is churn.

JUnit 5 is the only supported line. Mockito is 4.x on 3.0 and 5.x on later releases. `@MockBean` is deprecated in newer 3.x in favour of `@MockitoBean` from Framework 6.2, so the test rewrite should land with the application rewrite. Testcontainers earns its place here: schema drift between a local database and CI is exactly what hides a Hibernate mapping change.

Native images are a separate project. AOT needs reflection, resource and proxy hints, and libraries that reflect dynamically fail at runtime. `RuntimeHintsRegistrar` and `@RegisterReflectionForBinding` are not free. If the graph is not clean, native is a distraction.

One more thing on the build. The parent and the validation starter are usually all you need:

```xml
<parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.3.0</version>
</parent>

<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-validation</artifactId>
</dependency>
```

That starter brings `jakarta.validation-api` and Hibernate Validator 8; the BOM owns the versions. Do not leave `javax.validation:validation-api` on the classpath next to it.

## What I'd do next

Move the runtime to Java 17 as its own change. Then 2.6 → 2.7, warnings cleared. Run OpenRewrite, audit the classpath for `javax`, then go to 3.0. Security and Hibernate get their own review passes; a green build says nothing about either. Keep the properties migrator until the week before release, pin the ID strategy and timezone storage, and replace Sleuth before you touch tracing dashboards.

It is a fortnight of work if the dependency graph is small and a quarter if it is not. The mistake is calling it a version bump.
