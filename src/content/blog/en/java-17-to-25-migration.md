---
title: "Migrating enterprise applications from Java 17 to Java 25"
description: "A two-LTS migration strategy: what actually changed between 21 and 25, the integrity changes that break at runtime, and a plan for teams still on 17."
pubDate: 2026-12-08T09:00:00Z
lang: en
tags: ["Java", "Migration", "JVM"]
draft: false
---

## Two LTS jumps, one plan

Java 25 is the second LTS after 17, and most teams are not choosing between those two versions. They are choosing how many intermediate steps to take. I covered the 17 to 21 leg earlier. This one is about 21 to 25, and about an estate still running 17 in production.

The delta is less about language features than about the JVM's integrity boundary moving from reflection to native access and `sun.misc.Unsafe`. That is what fails in production.

## What actually became permanent

Between 22 and 25 the platform finalised unnamed variables and patterns (JEP 456, 22), the FFM API (JEP 454, 22), Markdown documentation comments (JEP 467, 23), the Class-File API (JEP 484, 24), stream gatherers (JEP 485, 24), scoped values (JEP 506, 25), module import declarations (JEP 511, 25), compact source files (JEP 512, 25) and flexible constructor bodies (JEP 513, 25). Record patterns, pattern matching for switch, virtual threads and sequenced collections were already final in 21.

Scoped values is the one I would adopt: it replaces the `ThreadLocal` caches that misbehave under virtual threads. Structured concurrency is not final; JEP 505 is its fifth preview, so keep `StructuredTaskScope` out of production unless you accept preview class files. Primitive types in patterns (JEP 507) is still preview, stable values (JEP 502) is preview, and the Vector API (JEP 508) is still an incubator.

String templates went the other way: previewed in 21 and 22, withdrawn before 23. If someone has `STR."..."` in a branch, it will not compile on 25.

## The integrity changes are the migration

The 21 to 25 window is where the JDK finished closing doors it started closing in 9 and 17. The Security Manager is the blunt one: JEP 486 permanently disabled it in 24. You cannot enable it at startup or install one at runtime, and `-Djava.security.manager=allow` is now an error. The API remains but does nothing; if a launch script still sets it, the JVM will not start. Use container and OS controls instead.

`sun.misc.Unsafe` is the long goodbye. JEP 471 deprecated its memory-access methods in 23, and JEP 498 started warning on first use in 24. On 25 the default is still `warn`; the plan is `deny` in 26 or later. Run your suite with `--sun-misc-unsafe-memory-access=deny`: the caller is usually not your code, but a serialiser, a caching library or a network transport. Upgrade it; `VarHandle` and the FFM API are the replacements.

JNI is the third door. JEP 472 made loading and linking native libraries a restricted operation in 24. The default is a per-module warning, easy to miss in a startup log. If you use native transports, a native JDBC client or an agent, grant access with `--enable-native-access=ALL-UNNAMED` (better, per module) and test with `--illegal-native-access=deny`.

This extends JEP 403's integrity-by-default policy: reflection was the first act, native access and Unsafe are the second.

| Change | Symptom | Action |
|---|---|---|
| Security Manager disabled (24) | Startup error; `System.setSecurityManager` throws | Remove the flag and the policy assumptions |
| Unsafe memory access (23, 24) | One warning naming the first caller | Upgrade the library; test with `=deny` |
| JNI restrictions (24) | A warning per module | `--enable-native-access`; test with `=deny` |
| `Thread.suspend` and `resume` removed (23) | `NoSuchMethodError` from an old jar | Upgrade the dependency; scan with JDK 21 too |
| COMPAT locale data removed (23) | `java.locale.providers=COMPAT` is ignored | Fix assertions and report templates |
| Annotation processing off by default (23) | Lombok getters become `cannot find symbol` | Declare processors; set `-proc:full` |
| Class file version 69 | `Unsupported class file major version 69` | Upgrade Lombok, ASM, Byte Buddy and agents |

## Removed APIs and quiet behaviour changes

The removed-API list for 22 to 25 is short: `Thread.countStackFrames` in 22, `Thread.suspend` and `resume` plus several `ThreadGroup` methods in 23, two fields in 24, two Swing methods in 25. The danger is the jars built against the old list. `Thread.suspend` was removed, not degraded: an old dependency gets `NoSuchMethodError`, an `Error` that often bypasses the catch block meant to handle it. I also run `jdeprscan` from 21, because 25 may no longer resolve a method it removed.

The quiet ones matter more. Since 23, `javac` does not run annotation processing unless you ask: no `-processor`, no processor path, no `-proc:only` or `-proc:full`, no processing. A Lombok project that compiled on 21 fails on 25 with `cannot find symbol` for every generated getter. Declare your processors and set `-proc:full`; Maven exposes it as `maven.compiler.proc`.

COMPAT locale data is gone in 23. The earlier article suggested `-Djava.locale.providers=COMPAT` as a crutch; on 25 it is ignored. Fix the assertions or implement a locale provider. This kind of change does not fail a build; it changes an invoice.

## Virtual threads are finally boring

Virtual threads were final in 21, but they pinned on `synchronized`. JEP 491 fixed that in 24: a virtual thread can block on a monitor without holding its carrier. `-Djdk.tracePinnedThreads`, which I recommended last time, was removed; use JFR and the `jdk.VirtualThreadPinned` event, which now records the reason and the carrier.

Pinning still happens when native code calls back into Java and blocks, and during class loading. The connection pool is still the limit: virtual threads move the queue, they do not create database connections.

Scoped values being final in 25 is the other half. `ScopedValue` gives per-request context without a copy per thread and without the leak when a thread is reused. Structured concurrency is still preview, so use scoped values now and wait for the scope API.

## GC, footprint and startup

Garbage collection changed more than the release notes suggest. Generational ZGC became the default in 23 (JEP 474) and the non-generational mode was removed in 24 (JEP 490), so `-XX:-ZGenerational` is no longer valid. G1 remains the default, with region pinning since 22 and late barrier expansion since 24. Shenandoah's generational mode became a product feature in 25 (JEP 521).

Two 25 features deserve a benchmark. Compact object headers (JEP 519) are now a product feature, enabled with `-XX:+UseCompactObjectHeaders`; they can reduce heap pressure, but they are opt-in. The AOT work (JEP 483 in 24, JEP 514 and 515 in 25) attacks startup, which matters more in containers than on a long-lived VM. A canary with production traffic is the only benchmark I trust.

Containers are mostly unchanged here. `-XX:+UseContainerSupport` has been on by default for years and cgroup v2 has been understood since 15. I check that an inherited image has not disabled it, that the base image is a pinned 25 JRE rather than `latest`, and what the JVM sees: `-XshowSettings:system` and `-Xlog:os+container:trace` beat guessing. Then set `-XX:MaxRAMPercentage` deliberately, because the heap is not the whole process.

## The plan for a 17 estate

For a team still on 17, I would not jump straight to 25 in production, and I would not insist on stopping at 21 either. Separate the build JDK, the runtime JDK and the bytecode target; each can move independently.

Step one is inventory, using the 25 tools on the 17 artefacts:

```bash
jdeps --jdk-internals --multi-release 25 -cp 'lib/*' app.jar
jdeprscan --release 25 --for-removal --class-path 'lib/*' app.jar
```

Do the same for every dependency jar. Step two is a build on 25 that still releases 17. That catches compiler and annotation-processing changes before you change what you ship:

```xml
<properties>
  <maven.compiler.release>17</maven.compiler.release>
  <maven.compiler.proc>full</maven.compiler.proc>
</properties>
```

Keep the 17 test job, then move the suite to 25 with the old bytecode: dependency, locale and flag failures surface there. Step three is the runtime canary: 17 bytecode on a 25 JVM, one instance, a full traffic cycle, with JFR and GC logs. If p99 or allocation regresses, roll back the image, not the commit. Step four is 25 bytecode on platform threads. Step five is virtual threads and scoped values per endpoint, then a GC review.

CI should be a matrix: 17 while you publish 17 bytecode, 21 if you keep a baseline, and 25 as the target. Pin the toolchain and `--release`; "everyone has 25 installed" is no build guarantee.

Finally, dependencies. Lombok added JDK 25 support in 1.18.40. ASM 9.8 added the Java 25 class file constant. Byte Buddy 1.17.5 first reads class file 69, so upgrade Mockito rather than pinning Byte Buddy by hand. Coverage agents, bytecode plugins and Java agents also read class files; an old one fails in a test with `Unsupported class file major version 69`, not in production. That is the good failure mode, but only if you run the tests.

```mermaid
flowchart TD
    A[17 production baseline] --> B[Inventory with JDK 25 tools]
    B --> C[Build on 25, release 17]
    C --> D[Full suite on 25, bytecode 17]
    D -->|failures| E[Fix dependencies, flags, locale]
    E --> D
    D -->|green| F[Canary 25 runtime, 17 bytecode]
    F -->|regression| A
    F -->|within budget| G[Release 25 bytecode]
    G --> H[Virtual threads and scoped values per endpoint]
    H --> I[GC and heap review]
    I --> J[Full rollout]
```

Migration is not a version number; it is a set of contracts you re-verify. The 21 stop is optional, the 25 target is not, and the integrity changes come first.

## References

- [OpenJDK: JEPs in JDK 25 integrated since JDK 21](https://openjdk.org/projects/jdk/25/jeps-since-jdk-21)
- [JEP 486: Permanently Disable the Security Manager](https://openjdk.org/jeps/486)
- [JEP 498: Warn upon Use of Memory-Access Methods in sun.misc.Unsafe](https://openjdk.org/jeps/498)
- [JEP 472: Prepare to Restrict the Use of JNI](https://openjdk.org/jeps/472)
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [JEP 519: Compact Object Headers](https://openjdk.org/jeps/519)
- [Oracle JDK 25 Migration Guide: Removed APIs](https://docs.oracle.com/en/java/javase/25/migrate/removed-apis.html)
- [Java Language Changes, Java SE 25](https://docs.oracle.com/en/java/javase/25/language/java-language-changes-summary.html)
- [JDK 23 Release Notes: annotation processing disabled by default](https://www.oracle.com/java/technologies/javase/23-relnote-issues.html)
- [ASM versions](https://asm.ow2.io/versions.html)
- [Lombok changelog](https://projectlombok.org/changelog)
