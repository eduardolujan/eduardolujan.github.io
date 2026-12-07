---
title: "Java 17 to 21: a migration that survives production"
description: "A pragmatic upgrade guide: feature inventory, removed and degraded APIs, toolchains, virtual-thread pitfalls, GC changes and a phased rollout with rollback."
pubDate: 2026-12-03
lang: en
tags: ["Java", "JVM", "Migration"]
draft: false
---

## Why 21 is worth the trouble

Java 21 is an LTS. So was 17, and that is the least interesting reason to move. The parts that matter change code and runtime behaviour: virtual threads (JEP 444), pattern matching for switch (JEP 441), record patterns (JEP 440), sequenced collections (JEP 431) and generational ZGC (JEP 439). The `String`/`StringBuilder` additions — ranged `indexOf`, `splitWithDelimiters`, `repeat` — delete helper methods.

Pattern matching is what I reach for first: it turns a sealed hierarchy into something the compiler checks. Generational ZGC is the quiet one, usually cheaper on allocation-heavy heaps. Usually. Measure it.

Still preview in 21: string templates (JEP 430), scoped values (JEP 446), structured concurrency (JEP 453), unnamed patterns and variables (JEP 443), the FFM API (JEP 442), the vector API (JEP 448). Preview class files are tied to the exact JDK. Keep them out of production.

## Inventory first, build second

I'd start with `jdeps`, not the pom. On the built artefact, `jdeps --jdk-internals` lists classes binding to `sun.*` and other unsupported internals — the failures that appear at runtime. `jdeprscan --release 21 --for-removal` finds APIs on the removal path. `jdeps --multi-release 21` catches code that only resolves on the new runtime. Source trees lie; jars do not.

Then the dependency matrix, because most upgrade failures belong to somebody else's bytecode. Lombok must be recent enough to open the right javac packages; older versions fail on 21 before your code compiles. Byte Buddy and ASM need to understand class file version 65. An old Byte Buddy surfaces as `Unsupported class file major version 65` in Mockito tests; old ASM throws on the same class. CGLIB is effectively unmaintained, so let the Spring Framework own its repackaged fork. JNA, Netty and the JDBC driver need current releases.

Use `--release 21`, not `source`/`target`: it pins the API signatures and the bytecode, so a removed method breaks the build rather than the first request.

## The removals that bite at runtime

Compile errors are cheap. The expensive changes hide in libraries and rarely exercised paths.

- `Thread.stop()`, `suspend()` and `resume()` throw `UnsupportedOperationException` since JDK 20. Old scheduling code calls them reflectively; nothing warns you until that branch runs.
- The Security Manager is deprecated for removal (JEP 411), and since JDK 18 `System.setSecurityManager` throws unless the JVM starts with `-Djava.security.manager=allow`. Container and OS controls replace it.
- Finalization is deprecated for removal (JEP 421, JDK 18). Finalizers still run, but `--finalization=disabled` exists and `finalize()` is leaving. Audit file handles and native memory; use `Cleaner`.
- `URL` constructors are deprecated since JDK 20. `new URL(string)` still works; `URI.create(string).toURL()` survives.
- CLDR became the default locale data in JDK 20. Date formats, first day of week, currency symbols and digit grouping change. Tests asserting formatted strings fail; reports change meaning without failing. `-Djava.locale.providers=COMPAT` buys time, not a strategy.
- The 32-bit x86 port is deprecated for removal in 21 (JEP 449), and `java.lang.Compiler` is gone. Delete either if present.

## Flags that vanish from under you

Start scripts are archaeology. CMS went in JDK 14 (JEP 363); biased locking has been obsolete since JDK 18. Both still turn up in copied start scripts. Removed `-XX` flags abort startup with "Unrecognized VM option". Obsolete ones such as `-XX:+UseBiasedLocking` only warn, which is worse: the warning scrolls past. `-XX:+PrintGCDetails`, `-XX:+PrintGC` and `-XX:+PrintGCTimeStamps` were removed in JDK 9. Use `-Xlog:gc*:file=gc.log:time,uptime,level,tags`.

G1 is the default. `-XX:+UseZGC` works, but generational ZGC is opt-in in 21: `-XX:+UseZGC -XX:+ZGenerational`. Non-generational stays the default until a later release. Run both on a canary; generational tends to win at high allocation rates, not on a large quiet heap. Do not copy G1 tuning into ZGC. `-XX:MaxGCPauseMillis` is not a ZGC control; leaving it there is a footgun.

## Pin the toolchain

A toolchain chooses the JDK; `release` pins the API and bytecode. I want both, because "everyone has 21 installed" is not a build guarantee.

```xml
<properties>
  <maven.compiler.release>21</maven.compiler.release>
</properties>

<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-toolchains-plugin</artifactId>
  <version>3.2.0</version>
  <configuration>
    <toolchains>
      <jdk><version>21</version></jdk>
    </toolchains>
  </configuration>
</plugin>
```

```kotlin
java {
    toolchain { languageVersion = JavaLanguageVersion.of(21) }
}
tasks.withType<JavaCompile>().configureEach {
    options.release.set(21)
}
```

Build on `eclipse-temurin:21-jdk`, run on `eclipse-temurin:21-jre`, never `latest`. Keep CI on 21, with a 17 job only while you still publish 17 bytecode.

## Pattern matching that earns its place

Sealed types plus record patterns give you exhaustiveness. A switch the compiler can check beats a visitor with a `default` branch that quietly ignores a new payment event.

```java
sealed interface PaymentEvent permits Authorised, Captured, Failed, Refunded {}
record Authorised(String orderId, Money amount, CardScheme scheme) implements PaymentEvent {}
record Captured(String orderId, Money captured, String pspReference) implements PaymentEvent {}
record Failed(String orderId, DeclineReason reason, boolean retryable) implements PaymentEvent {}
record Refunded(String orderId, Money amount, RefundReason reason) implements PaymentEvent {}
record Money(long minorUnits, Currency currency) {}

static String describe(PaymentEvent event) {
    return switch (event) {
        case Authorised(String orderId, Money(long amount, var currency), CardScheme scheme) ->
                "Order %s authorised for %d %s via %s".formatted(orderId, amount, currency, scheme);
        case Captured(String orderId, Money money, var psp) ->
                "Order %s captured %s (%s)".formatted(orderId, money, psp);
        case Failed(String orderId, DeclineReason reason, boolean retryable) when retryable ->
                "Order %s soft-declined (%s), retry scheduled".formatted(orderId, reason);
        case Failed(String orderId, DeclineReason reason, boolean retryable) ->
                "Order %s hard-declined (%s), no retry".formatted(orderId, reason);
        case Refunded(String orderId, Money money, RefundReason reason) ->
                "Order %s refunded %s (%s)".formatted(orderId, money, reason);
    };
}
```

Adding a fifth event stops `describe` compiling. Good. The nested `Money(long amount, var currency)` pattern does real work, and the `when` guard keeps retry policy in one expression. I would not use this for a two-case enum; the ceremony is not worth it.

## Virtual threads, one endpoint at a time

`Executors.newVirtualThreadPerTaskExecutor()` gives one virtual thread per task. The gain is concurrency for blocking I/O, not CPU throughput, and not a bad JDBC driver.

Pinning is the first trap. In 21, a virtual thread blocking inside `synchronized` or a native frame pins its carrier. Enough pinned carriers and the scheduler stalls. Run staging with `-Djdk.tracePinnedThreads=full` and watch `jdk.VirtualThreadPinned` in JFR. Replace hot `synchronized` blocks with `ReentrantLock` where you own the code; you cannot fix a driver that synchronises internally. ThreadLocal still works, but caches sized for hundreds of platform threads leak at scale. Scoped values are the answer eventually. In 21 they are preview, so no.

CPU-bound work stays on `Executors.newFixedThreadPool(Runtime.getRuntime().availableProcessors())`. For JDBC, the connection pool is the limit: 20 connections behind 10,000 virtual threads move the queue; they do not remove it. Ugly, but that is the constraint.

## Test on 21, then canary

Run the suite on 21 before changing what you ship: old bytecode, new JVM. Dependency, locale and flag failures surface there. Then publish 21 bytecode with platform threads. Virtual threads come later, per endpoint.

Canary one instance with `-XX:StartFlightRecording=filename=app.jfr,settings=profile` and the `-Xlog:gc*` line. Compare p99, allocation rate, GC CPU and thread counts with the 17 baseline across a full traffic cycle. A canary fed only healthy traffic proves nothing.

Rollback should not need a rebuild. Keep the previous image deployable, or build two artefacts from one commit with `--release 17` and `--release 21`. Multi-release JARs work, but they add packaging risk I do not want at 03:00.

| Change | Symptom at runtime | Action |
|---|---|---|
| `Thread.stop/suspend/resume` throw `UnsupportedOperationException` | A pool or scheduler dies on a rarely used path | Find reflective callers; replace the library |
| Security Manager disabled by default | `System.setSecurityManager` throws at startup | Remove policy assumptions; use OS or container controls |
| CLDR locale data default | Dates, currency and week boundaries change | Fix assertions; only then consider `COMPAT` |
| Byte Buddy or ASM too old | `Unsupported class file major version 65` in tests | Upgrade Mockito, Byte Buddy and ASM |
| Removed GC flags | JVM refuses to start: unrecognised option | Rewrite start scripts for `-Xlog` and 21 flags |
| `synchronized` around blocking I/O | Pinned carriers and throughput collapse | Use `ReentrantLock` or platform threads for that path |
| Virtual threads behind a small JDBC pool | Higher latency with no throughput gain | Size the pool to the database, not the thread count |
| Finalizers relied on for cleanup | Leaks when `--finalization=disabled` is used | Use `Cleaner` or try-with-resources |

## A phased plan with a way back

```mermaid
flowchart TD
    A[Baseline: build and run on 17] --> B[Full suite on 21, bytecode still 17]
    B -->|failures| B1[Fix dependencies, locale, flags]
    B1 --> B
    B --> C[Ship 21 bytecode, platform threads]
    C --> D[Canary one instance with JFR and GC logs]
    D -->|p99 or allocation regression| R[Roll back to previous 17 image]
    R --> A
    D -->|within budget| E[Enable virtual threads per endpoint]
    E -->|pinning or latency regression| R
    E --> F[Review GC: G1 vs generational ZGC]
    F --> G[Full rollout]
```

## What I'd do next

- Run `jdeps --jdk-internals`, `jdeprscan --release 21 --for-removal` and `jdeps --multi-release 21` on the jar.
- Pin the toolchain and `--release 21`.
- Upgrade Lombok, Byte Buddy, ASM, Netty, JNA and the JDBC driver first.
- Fix locale assertions before blaming the runtime.
- Ship 21 bytecode on platform threads, then enable virtual threads per endpoint.
- Canary with JFR and GC logs; keep the old image ready.
- Leave preview features out of production.

The migration is a build that pins its inputs and a rollout that can go backwards.
