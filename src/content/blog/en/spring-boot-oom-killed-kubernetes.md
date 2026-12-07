---
title: "Why your Spring Boot application dies in Kubernetes"
description: "Exit code 137 is the kernel, not the JVM. A practical guide to cgroup v2 limits, JVM container awareness, non-heap memory and the flags that decide whether your Spring Boot pod survives."
pubDate: 2026-12-09T09:00:00Z
lang: en
tags: ["Spring Boot", "Kubernetes", "JVM"]
draft: false
---

## The pod that restarts without a stack trace

A Spring Boot pod restarts at night. The log stops mid-request: no exception, no shutdown hook, no heap dump. `kubectl describe pod` says `Reason: OOMKilled`, `Exit Code: 137`. Someone raises the memory limit, it survives a while, and then it happens again.

It is rarely a JVM bug. Two out-of-memory systems are being read as one: the kernel killed the container because its cgroup exceeded a memory limit, and the JVM was never asked. Exit code 137 is 128 plus 9, `SIGKILL`, so no Java code ran and nothing could log why.

`OOMKilled` is the clue, not 137 alone: a failed liveness probe also ends in `SIGKILL`. And keep it separate from `java.lang.OutOfMemoryError`, the JVM's own exception: it has a stack trace, usually exits 1, and can be caught and dumped. One is a Java allocation failure; the other is the Linux OOM killer.

## What the JVM actually sees in a container

With `-XX:+UseContainerSupport` (default true), HotSpot reads the cgroup limit instead of the node's memory. `-XX:MaxRAM` becomes the minimum of physical memory and the environment's constraint, and the heap derives from it. On cgroup v2 the file is `memory.max`. JDK 15 added cgroup v2 support, JDK 17 is the safe baseline, and Kubernetes has had cgroup v2 stable since 1.25. JDK 21 detects it correctly; an old JDK 8 build may silently see the host's memory.

The troublesome default is `-XX:MaxRAMPercentage`, at 25 per cent. A 1 GiB limit gives a 256 MiB maximum heap: a polite JVM and an impolite application. A Spring Boot app with a connection pool, caches and Hibernate will not fit comfortably: either the heap fills and you get a Java `OutOfMemoryError`, or non-heap regions push the cgroup over the line and the kernel kills the process. Raising the limit without changing the percentage only moves the wall. `java -XshowSettings:system -version` shows what was detected on Linux; `-XX:+PrintFlagsFinal` shows the effective flags. Run both in the pod.

CPU comes from the cgroup quota too, and it matters for memory. Processor count sizes GC threads and internal pools, and `-XX:ActiveProcessorCount` overrides it. A CPU limit is a CFS quota, not a core reservation: once the cgroup spends it, every thread waits for the next period, GC threads included. Throttling stretches GC pauses and JIT work, and a tight limit can starve a liveness probe into the 137 you are investigating. Check throttling before blaming the heap.

Requests and limits do different jobs. A request is what the scheduler reserves and what protects a pod from node-pressure eviction; a limit is what the kernel enforces. The JVM sizes the heap from the limit, not the request: a 512 MiB request with a 4 GiB limit is scheduled as a small pod and plans a large heap. A limit without a request is copied into the request; with no limit, the JVM sees node memory and the node OOM killer becomes your limit.

## The heap is not the process

`-Xmx` caps one region. The cgroup counts every page the process touches: metaspace, code cache, thread stacks, direct buffers, GC metadata, JNI and native libraries, JVM internals, and virtual-thread stack chunks, which live in the Java heap. A pod can be OOMKilled with a heap nowhere near its maximum.

Metaspace holds class metadata and has no default cap. Spring generates proxies and CGLIB subclasses, and every dynamic class consumes metadata; cap it too low and you trade an OOM kill for `OutOfMemoryError: Metaspace` during a deploy. The code cache holds JIT code, 240 MB maximum by default with tiered compilation; when it fills, the compiler stops and throughput collapses while memory looks fine. Platform thread stacks default to 1 MB on Linux/x64 and 2 MB on Linux/AArch64, reserved up front and committed as used. Direct buffers used by Netty, NIO and TLS sit outside the heap under `-XX:MaxDirectMemorySize`. G1's card table, remembered sets and bitmaps grow with the heap. JNI libraries and compression code allocate native memory that no JVM flag controls.

| Region | What it holds | Control on JDK 21 | Default |
|---|---|---|---|
| Java heap | Objects, plus virtual-thread stack chunks | `-XX:MaxRAMPercentage` or `-Xmx` | 25% of `MaxRAM` |
| Metaspace | Class metadata, compressed class space | `-XX:MaxMetaspaceSize` | Unlimited |
| Code cache | JIT-compiled methods | `-XX:ReservedCodeCacheSize` | 240 MB with tiered compilation |
| Platform thread stacks | One stack per platform thread | `-Xss` / `-XX:ThreadStackSize` | 1 MB Linux/x64, 2 MB Linux/AArch64 |
| Direct buffers | NIO, Netty, TLS | `-XX:MaxDirectMemorySize` | JVM chooses when unset |
| GC structures | Card table, remembered sets, bitmaps | Heap size and collector choice | Collector-specific |
| JNI and native libraries | malloc, OpenSSL, compression, drivers | Library-specific | Not tracked by NMT |
| JVM internals | Interpreter, compilers, symbols, JFR buffers | Few flags | Mostly fixed |

Native Memory Tracking covers the JVM-owned part: `-XX:NativeMemoryTracking=summary`, then `jcmd <pid> VM.native_memory summary` (or `summary.diff` against a baseline). It adds 5–10 per cent overhead and does not track third-party native code or JDK class libraries. It will explain metaspace, code cache, stacks, GC and JVM internals; it will not explain a native allocator or a library that inflated RSS. Use it to rule regions in or out.

## What JDK 21 changes

JDK 21 supports cgroup v2 fully, defaults to G1, and still sets `MaxRAMPercentage` to 25. Do not assume a newer LTS is more aggressive.

Virtual threads are the 21-specific wrinkle. Their stacks are heap-allocated stack-chunk objects that grow and shrink with call depth, so `-Xss` sizes platform threads, not them. Cheap per waiting task, but the cost moves into the heap: deep stacks, `ThreadLocal` caches and millions of parked threads compete for `-Xmx`. In 21, blocking inside `synchronized` or a native frame pins the carrier; JDK 24's JEP 491 fixes the monitor part. JFR emits `jdk.VirtualThreadPinned` at a 20 ms threshold, the cheapest way to see it. And JEP 444 warns that G1 does not support humongous stack chunks: a virtual-thread stack reaching half the region size (as small as 512 KB) can throw `StackOverflowError` with heap to spare.

## Turning a limit into a budget

I start Spring Boot with the heap at 60–70 per cent of the limit, not 90, and explicit caps on what can grow silently. `-XX:MaxRAMPercentage=65` on 2 GiB gives a 1.3 GiB heap and leaves about 700 MiB. `-XX:InitialRAMPercentage=40` shortens the startup ramp. `-XX:MaxMetaspaceSize=192m` is generous and finite. `-XX:ReservedCodeCacheSize=128m` covers normal JIT; check `jcmd <pid> Compiler.codecache` before lowering it. `-Xss512k` halves the platform-thread reservation, and I would not go much lower with Spring and a JDBC driver on the stack. `-XX:MaxDirectMemorySize=128m` makes direct-buffer leaks fail fast. The caps are fences, not reservations: too low and you get a different outage. Never set both `-Xmx` and `MaxRAMPercentage`; the percentage keeps the Kubernetes limit as the single source of truth.

## The Deployment, with the arithmetic visible

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
spec:
  replicas: 3
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders
    spec:
      containers:
        - name: orders
          image: orders:1.0.0
          env:
            - name: JAVA_TOOL_OPTIONS
              value: >-
                -XX:InitialRAMPercentage=40
                -XX:MaxRAMPercentage=65
                -XX:MaxMetaspaceSize=192m
                -XX:ReservedCodeCacheSize=128m
                -Xss512k
                -XX:MaxDirectMemorySize=128m
                -XX:+HeapDumpOnOutOfMemoryError
                -XX:HeapDumpPath=/var/dumps
                -Xlog:gc*:stdout:time,uptime,level,tags
          resources:
            requests:
              cpu: 500m
              memory: 1Gi
            limits:
              cpu: "2"
              memory: 2Gi
          volumeMounts:
            - name: dumps
              mountPath: /var/dumps
      volumes:
        - name: dumps
          emptyDir:
            sizeLimit: 8Gi
```

At 2 GiB, 65 per cent is about 1.3 GiB of heap. Metaspace, code cache and direct buffers add at most 448 MiB. Add 100 MB for 200 platform threads at 512 KB, plus GC and JVM internals, and it still fits with headroom. A sidecar would sit inside the pod's total but outside this limit.

The 1 GiB memory request is deliberately below the limit. That is honest only if the working set stays near 1 GiB; otherwise the scheduler packs the node and the kubelet evicts you. The JVM does not read the request: it sizes from the 2 GiB limit. That asymmetry is the point. The 500m CPU request with a 2-core limit leaves quota for GC and JIT bursts; if p99 matters more, raise the request and drop the CPU limit.

## The troubleshooting playbook

Start with the pod, not the JVM.

```bash
kubectl describe pod orders-7d9c8b6f4-x2vql
kubectl logs orders-7d9c8b6f4-x2vql --previous
```

`Last State` gives the reason and exit code; `Events` separates a cgroup OOM from a liveness kill or an eviction. Then compare what the kernel sees with what the JVM thinks:

```bash
cat /sys/fs/cgroup/memory.max
cat /sys/fs/cgroup/memory.current
cat /sys/fs/cgroup/memory.events
jcmd 1 VM.native_memory summary
jcmd 1 GC.heap_info
jcmd 1 VM.metaspace
jcmd 1 Thread.print
jcmd 1 Compiler.codecache
```

With a private cgroup namespace, `/sys/fs/cgroup` is the container's cgroup; otherwise read `/proc/self/cgroup`. `memory.events` is the file people forget: `oom_kill` proves the kernel killed something here, and a rising `high` means throttling before the kill. `jcmd` needs the JVM's user; if the app is PID 1, `jcmd 1 ...` works, and `jcmd -l` may not list it inside a container.

For more than a snapshot:

```bash
jcmd 1 JFR.start name=oom settings=profile duration=5m filename=/var/dumps/app.jfr
jcmd 1 GC.heap_dump /var/dumps/heap.hprof
```

A heap dump is a disk file roughly the size of the live heap and can pause the JVM. Never write it to a memory-backed `emptyDir`, or the dump causes the OOM kill you are investigating. JFR is cheaper and shows allocation hot spots, GC pauses and pinning, but not the native allocator.

With Actuator, the metrics are the long view: `jvm.memory.used` and `jvm.memory.max` tagged by `area` and `id`, `jvm.buffer.memory.used`, `jvm.gc.pause`, `jvm.threads.live`. Query `/actuator/metrics/jvm.memory.used?tag=area:nonheap`. Alert on the container working set against the limit, not only on heap usage: the kill line belongs to the cgroup.

```mermaid
flowchart TD
    A[Pod restarts] --> B{kubectl describe pod<br/>last state reason}
    B -->|OOMKilled, exit 137| C[Kernel killed the container<br/>cgroup memory.max exceeded]
    B -->|Error, exit 1| D[java.lang.OutOfMemoryError in logs]
    C --> E{Heap near max?}
    E -->|yes| F[Lower MaxRAMPercentage<br/>or raise the memory limit]
    E -->|no| G[jcmd VM.native_memory summary]
    G --> H{Which region grows?}
    H -->|Metaspace| I[Cap MaxMetaspaceSize<br/>check class loaders]
    H -->|Thread| J[Cap Xss<br/>check thread leaks]
    H -->|Other or native| K[Direct buffers, JNI, GC]
    C --> L{Heavy CPU throttling?}
    L -->|yes| M[Raise CPU limit or request]
    D --> N[jcmd GC.heap_info<br/>heap dump if needed]
```

Treat the container limit as the real contract: a heap percentage with headroom, explicit caps on the regions that grow silently, and a request that reflects reality. Then instrument the cgroup, not only the heap. These incidents stop being mysterious once you can see which region crossed the line.

## References

- [The java Command, Java SE 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
- [Virtual Threads, Java SE 21](https://docs.oracle.com/en/java/javase/21/core/virtual-threads.html)
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)
- [Native Memory Tracking, Java SE 21](https://docs.oracle.com/en/java/javase/21/vm/native-memory-tracking.html)
- [The jcmd Command, Java SE 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jcmd.html)
- [Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [About cgroup v2](https://kubernetes.io/docs/concepts/architecture/cgroups/)
- [Node-pressure Eviction](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/)
- [Control Group v2, Linux kernel documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [Spring Boot Actuator Metrics](https://docs.spring.io/spring-boot/reference/actuator/metrics.html)
