---
title: "Are virtual threads killing reactive programming?"
description: "A working comparison of virtual threads and reactive code in Java: carrier threads, heap-backed stacks, pinning after JDK 24, backpressure, observability and when each model still earns its place."
pubDate: 2026-12-07T00:30:00Z
lang: en
tags: ["Java", "Virtual Threads", "Software Architecture"]
draft: false
---

## The short answer

No. But virtual threads have taken away the main reason most teams reached for reactive programming in the first place.

I've written both styles. Blocking servlet code behind a thread pool, and Reactor chains where a single `flatMap` decides whether your afternoon is fine. Both can be correct. The difference that matters is what each model makes cheap.

When virtual threads became final in JDK 21 (JEP 444), thread-per-request got its scalability back without forcing you into callbacks. That does not delete WebFlux. It redraws the default. Reactive is now a specialised tool for streaming, backpressure and very large fan-out, not the only way to survive I/O.

## What a virtual thread is, and what it isn't

A virtual thread is still a `Thread`. The JDK schedules it onto a small set of platform threads called carriers. When it blocks on I/O, it unmounts, the carrier is released, and another virtual thread runs on it. The diagram is the whole idea:

```mermaid
flowchart LR
    subgraph VT["Virtual threads: one task per request"]
        r1[Request A] --> v1[Virtual thread A]
        r2[Request B] --> v2[Virtual thread B]
        r3[Request C] --> v3[Virtual thread C]
        v1 --> c1[Carrier 1]
        v2 --> c1
        v3 --> c2[Carrier 2]
    end
    subgraph EL["Event loop: callbacks per request"]
        r4[Request A] --> loop[Event loop thread]
        r5[Request B] --> loop
        r6[Request C] --> loop
        loop --> q[Queued callbacks / reactive chain]
    end
```

The sentence people skip in the docs is this one: virtual threads are not faster threads. They do not run code faster than platform threads; they provide scale (throughput), not speed (latency). If your workload is CPU-bound, or your bottleneck is one hot lock, virtual threads do nothing for you. They also do not remove the need to bound work. They remove the thread as the thing you bound.

## Memory changes the mental model

A platform thread wraps an OS thread, with a stack the operating system maintains. You pay for that stack whether the thread is busy or parked. A virtual thread's stack lives on the Java heap as stack chunks that grow and shrink while it runs. That is what makes millions of them possible in one JVM.

Possible is not free. Each parked virtual thread still holds its continuation, its thread locals and whatever objects its request captured. Heap is the budget now, not native thread slots.

That is why pooling virtual threads is an anti-pattern. A pool exists to reuse an expensive resource. Virtual threads are cheap and scoped to a task. `Executors.newVirtualThreadPerTaskExecutor()` creates one per task instead of queueing tasks behind a fixed set of workers. If you need to limit concurrency against a downstream service, use a `Semaphore`, or let the connection pool do it. A ten-connection JDBC pool already blocks the eleventh caller; adding a semaphore on top just creates a second queue.

`ThreadLocal` deserves the same scepticism. Caching a `SimpleDateFormat` per thread made sense when threads were reused. With one virtual thread per task, you instantiate it per task and multiply memory. Prefer immutable formatters, or scoped values, final in JDK 25 (JEP 506).

## Pinning advice has an expiry date

For a while, the standard warning was that a virtual thread blocking inside `synchronized` stays pinned to its carrier, so the carrier cannot serve anyone else. That was true in JDK 21. JEP 491, delivered in JDK 24, reworked monitor ownership so a virtual thread can unmount inside `synchronized` blocks and methods. The JDK 25 documentation lists only native methods and foreign functions as pinning causes.

So when a 2023 post tells you to replace every `synchronized` with `ReentrantLock`, check the JDK. On 21 it is good advice for hot, blocking sections. On 24+ it is mostly unnecessary; keep it for code that blocks in native frames.

Measure rather than guess. JFR emits `jdk.VirtualThreadPinned` when a pinned thread blocks longer than 20 ms, and that event is enabled by default. `jcmd <pid> Thread.dump_to_file -format=json <file>` produces a thread dump that includes virtual threads. `jdk.VirtualThreadStart` and `jdk.VirtualThreadEnd` are disabled by default, so enable them in a JFR configuration when you need the full lifecycle.

## Where reactive still wins

Backpressure. This is the argument I care about, and virtual threads do not answer it. A virtual thread writing to a slow consumer blocks. With a million of them, you have a million blocked producers and a buffer growing somewhere. Reactive Streams makes demand explicit: the consumer requests n items and the producer respects it. For streaming responses, server-sent events, large transfers or any pipeline that must not outrun a slow sink, that is a real advantage. Spring WebFlux is built on it.

Very large fan-out with tiny per-item work is the second case. If one request fans out to hundreds of downstream calls, each returning a small payload, an event loop multiplexes them on a handful of threads without allocating hundreds of stacks. Virtual threads make hundreds of threads affordable, but affordable is not free; the heap and the scheduler still do the work.

Third: you already have a Reactor codebase, with operators, metrics and tests built around it. Rewriting it into blocking code because virtual threads exist is a project, not a refactor.

## Where virtual threads simplify

Request-per-thread with blocking dependencies. Spring MVC, JDBC, a servlet stack, a synchronous HTTP client: all of it works as written. In Spring Boot 3.2 or later, `spring.threads.virtual.enabled=true` makes the framework use virtual threads where it previously used platform-thread pools. No `Mono`, no `flatMap`, no context handoff to debug. The Spring documentation recommends Java 24 or later for the best experience, which lines up with the pinning fix.

The code reads top to bottom. A stack trace points at the line that blocked. A debugger works. That is worth a lot on a team that is not already fluent in reactive operators.

One caveat: do not mix the models carelessly. Blocking inside an event loop is still a bug. And your real concurrency is still the smallest pool in the path. Virtual threads let 10,000 requests be in flight; the database lets 20 queries run. The queue moves; it does not vanish.

## A small example

```java
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public class ThreadingDemo {

    private static final int TASKS = 200;
    private static final int POOL_SIZE = 20;
    private static final long IO_MILLIS = 200;

    public static void main(String[] args) throws Exception {
        run("fixed pool", Executors.newFixedThreadPool(POOL_SIZE));
        run("virtual threads", Executors.newVirtualThreadPerTaskExecutor());
    }

    private static void run(String label, ExecutorService executor) throws Exception {
        long start = System.nanoTime();
        try (executor) {
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < TASKS; i++) {
                futures.add(executor.submit(ThreadingDemo::simulateIo));
            }
            for (Future<?> future : futures) {
                future.get();
            }
        }
        long elapsedMillis = (System.nanoTime() - start) / 1_000_000;
        System.out.printf("%s: %d ms%n", label, elapsedMillis);
    }

    private static void simulateIo() {
        try {
            Thread.sleep(IO_MILLIS); // stands in for a blocking JDBC or HTTP call
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

What it demonstrates: with 200 tasks and a pool of 20, the fixed pool runs them in ten waves, because each task holds its thread while sleeping. The virtual-thread executor starts all 200 and parks each one, so wall-clock time is set by the slowest task rather than by tasks divided by pool size. The printed numbers only illustrate scheduling. `sleep` does no work, so this is not a throughput benchmark. Swap the sleep for a JDBC call and the gap depends on how much time each task blocks versus how much concurrency the database allows.

What the example does not show is memory. Two hundred threads is nothing. Run a million parked virtual threads and the heap becomes the interesting number.

## Structured concurrency, briefly

Coordinating a group of subtasks by hand is still awkward; cancellation and error propagation are easy to get wrong. Structured concurrency treats a family of subtasks as one unit. `StructuredTaskScope` remains a preview API in JDK 25 (JEP 505, fifth preview), so it needs `--enable-preview` and has no place in production yet. Scoped values, its natural companion for context propagation, are final in JDK 25 (JEP 506). On JDK 21, watch it; do not build on it.

## Decision matrix

| Workload | Default choice | Why |
| --- | --- | --- |
| Request/response CRUD over JDBC | Virtual threads | Blocking code stays readable; the connection pool bounds concurrency |
| Aggregating a few downstream HTTP calls per request | Virtual threads | Sequential code, simple timeouts, readable stack traces |
| Streaming large responses or server-sent events | Reactive | Backpressure is part of the contract, not an afterthought |
| Pipeline with a slow consumer | Reactive | Explicit demand prevents unbounded buffering |
| Fan-out to hundreds of services per request | Either, then measure | Virtual threads are simpler; an event loop uses less heap per in-flight call |
| CPU-bound work | Neither | Size the CPU pool; virtual threads add nothing |
| Existing Reactor codebase | Reactive | A rewrite needs a reason bigger than fashion |
| New servlet app on JDK 21+ | Virtual threads | One property, no paradigm change |

## My position

Virtual threads did not kill reactive programming. They ended its monopoly on scalable I/O in Java. That is healthy. Reactive remains the right tool when the data flow itself needs to be controlled: streams, backpressure, pipelines that must not drown a slow consumer. For the common request-per-thread service that talks to a database and a couple of APIs, virtual threads give you most of the scalability with none of the cognitive tax.

I would start new blocking services on virtual threads, keep WebFlux where streaming or backpressure is the core requirement, and refuse to rewrite either one into the other without a measurement and a reason.

## References

- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
- [JEP 505: Structured Concurrency (Fifth Preview)](https://openjdk.org/jeps/505)
- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [Java 25 Core Libraries: Virtual Threads](https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html)
- [Java 25 Core Libraries: Structured Concurrency](https://docs.oracle.com/en/java/javase/25/core/structured-concurrency.html)
- [Java 21 API: `Thread`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Thread.html)
- [Spring Boot reference: SpringApplication (virtual threads)](https://docs.spring.io/spring-boot/reference/features/spring-application.html)
- [Spring Framework reference: WebFlux](https://docs.spring.io/spring-framework/reference/web/webflux.html)
- [Spring blog: Spring Boot 3.2, Java 21 and virtual threads](https://spring.io/blog/2023/09/09/all-together-now-spring-boot-3-2-graalvm-native-images-java-21-and-virtual)
