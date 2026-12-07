---
title: "Structured concurrency: when a task fails, its siblings must die"
description: "A failing Future leaves its siblings running: how StructuredTaskScope confines subtask lifetimes, propagates failures, cancels the rest and shows the hierarchy in a thread dump."
pubDate: 2026-12-13T09:00:00Z
lang: en
tags: ["Java", "Virtual Threads", "Software Architecture"]
draft: false
---

## The Future that outlives its parent

A request handler needs a user and an order. Two calls, no dependency between them, so it submits both to an executor and joins them. The user lookup throws. The handler catches the exception, returns a 500, and the request is over.

Except it is not. The order call is still running, still holding a thread, still talking to a database, and nobody is waiting for its result any more. I compiled a tiny version of this scenario and ran it on JDK 21: the parent fails after 200 ms, and the child keeps printing for another second.

That is not a memory leak. It is a leak of lifetime. And it is the normal outcome of combining `ExecutorService` with `Future`.

## The problem is the shape of the code

`Future` was designed for tasks whose results you collect later, maybe from another thread, maybe never. It has no notion of a parent. Nothing in the API says that the order lookup belongs to the same unit of work as the user lookup, so when one fails there is no mechanism that says "the rest is now pointless".

You can approximate it by hand: keep the futures in a list, catch the exception, call `cancel(true)` on each one, and hope every task responds to interruption. In practice most people skip the list, and the cancellation never happens.

The failure is not that the code is wrong. The failure is that the code cannot express the relationship it relies on.

## What a scope actually does

Structured concurrency makes the relationship explicit. A task opens a scope, forks subtasks inside it, and joins them as a unit. The scope is a lexical block, usually a try-with-resources, and its contract is simple: when the block ends, every subtask has finished, failed or been cancelled. No thread outlives the scope.

The vocabulary matters:

| Term | Meaning |
| --- | --- |
| Scope | The unit that owns the subtasks. The thread that opens it is the owner. |
| Fork | Start a subtask. By default it runs on a new virtual thread. |
| Subtask | The handle to a forked task, with a state (running, successful, failed). |
| Join | Wait until the scope's policy is satisfied. |
| Joiner | The policy that decides when to stop waiting and with what result. |

The policy is where the interesting design lives. The default waits for all subtasks to succeed or any subtask to fail. Other joiners can collect every result, or take the first success and cancel the rest.

## The API in JDK 25

JEP 505 is the fifth preview, so this is not a stable API and the flags are mandatory: `javac --release 25 --enable-preview`, `java --enable-preview`.

The JDK 25 shape is cleaner than the one I learned first. `StructuredTaskScope` is opened with static factory methods instead of public constructors. The zero-argument `open()` covers the common case. `join()` now returns the outcome or throws, instead of returning the scope and leaving you to call `throwIfFailed()`. `ShutdownOnFailure` and `ShutdownOnSuccess` are gone, replaced by `Joiner`. And the methods enforce their own order: you cannot fork after joining, and you can join only once.

Two details are easy to miss. Subtasks inherit `ScopedValue` bindings from the owner, which makes scoped values and structured concurrency a natural pair. And the JSON thread dump shows the scope hierarchy, so a dump does not just list threads but groups them under the task that forked them.

## Five previews, one lesson

| JDK | JEP | Change |
| --- | --- | --- |
| 19-20 | 428, 437 | Incubator |
| 21 | 453 | Preview; `fork` returns `Subtask` instead of `Future` |
| 22-24 | 462, 480, 499 | Re-previews, API refinements |
| 25 | 505 | Factory methods, `Joiner`, `join()` returns or throws |
| next | 525 | Sixth preview |

The lesson is not that the API is unstable. It is that the API is being reviewed in public, and each review changed something real. Code written against the JDK 21 preview does not compile on 25. If you adopt it, pin the JDK version in the article, the example repository and your notes.

## The same handler, structured

```java
try (var scope = StructuredTaskScope.open()) {
    Subtask<String> user = scope.fork(() -> findUser());
    Subtask<String> order = scope.fork(() -> fetchOrder());
    scope.join();
    return new Response(user.get(), order.get());
}
```

The difference is not the line count. It is what happens when `findUser` throws: `join` cancels `fetchOrder`, the try-with-resources waits for it to finish, and the exception surfaces as a `FailedException`. The handler can no longer return while a sibling is still running, because there is no sibling left.

The full examples, with the exact versions and commands, are in the companion repository: [java-examples](https://github.com/eduardolujan/java-examples).

```mermaid
flowchart TD
    A[handle] --> B[StructuredTaskScope.open]
    B --> C[fork findUser]
    B --> D[fork fetchOrder]
    C --> E{fails}
    E -- yes --> F[join cancels siblings]
    D --> F
    F --> G[join returns or throws]
    G --> H[try-with-resources closes the scope]
```

## Watching it in a thread dump

When a scope hangs, the dump tells you which subtask is stuck and under which parent:

```bash
jcmd <pid> Thread.dump_to_file -format=json dump.json
```

The scope appears as a group with its forked threads and their stack traces. Compare that with a flat list of `pool-1-thread-7` entries and you understand why the hierarchy matters at 3 a.m.

## Trade-offs

| Concern | Executor + Future | StructuredTaskScope | Reactive |
| --- | --- | --- | --- |
| Lifetime | Unbounded, manual | Confined to the block | Confined to the subscription |
| Cancel on failure | Manual | By the joiner policy | By operator |
| Programming style | Blocking | Blocking | Non-blocking |
| Backpressure | None | None | Native |
| Observability | Thread pools | Scope hierarchy | Chain diagnostics |
| Status | Stable | Preview | Stable |

The comparison is not "which one wins". They answer different questions. Structured concurrency is the best tool when you have a blocking fan-out whose pieces belong together and you want the failure of one to stop the others. Reactive is still the right answer for streams, backpressure and long-lived event processing. And plain `ExecutorService` remains fine for work whose lifetime is genuinely independent from the caller, like a background job.

## Where it stops helping

Structured concurrency is not a universal replacement. For CPU-bound work the scope does not create parallelism beyond your cores, and virtual threads do not make computation faster. If the task must outlive the request, a scope is the wrong shape by definition, because its contract is to join before the block ends. Streaming is another mismatch: a scope joins a finite set of subtasks while a stream models a flow of events with backpressure. And libraries built on `ThreadLocal` assumptions may behave differently across virtual threads; a scope does not fix that either.

## Mistakes I keep seeing

1. Reading `subtask.get()` before `join()`.
2. Opening the scope outside the try-with-resources, or not closing it.
3. Catching `FailedException` and swallowing it.
4. Forking work that uses another executor, and assuming the scope controls it.
5. Assuming a successful `join` cancels the remaining tasks. It does not, unless your joiner says so.
6. Shipping preview code to production without pinning the JDK and reading the next JEP.

## A joiner is a policy, not a flag

The zero-argument `open()` gives you the policy most people want: wait until every subtask succeeds, or cancel the rest as soon as one fails. But the joiner is an interface, not a boolean. That means you can express policies that used to require a custom subclass: collect every successful result and ignore failures, return the first success and cancel the others, or fold the outcomes into a domain object. Each policy answers a different product question. A dashboard that can render partial data wants all successes. A search that needs one answer wants the first success. A checkout wants no partial success at all.

There is a subtlety worth knowing: when a subtask fails, its exception is not thrown inside `fork()`. It is preserved in the subtask and surfaces when the joiner decides the outcome or when you call `get()`. That is what makes cancellation safe: the scope can cancel siblings without losing the original failure. It is also why swallowing the exception after `join` is such a common bug.

## Production advice

Treat it as an experiment with a real payoff: use it in a branch, measure the thread dumps and the error paths, and do not depend on the API until the structured concurrency JEP is final. Keep the scope as small as possible, always inside try-with-resources, and give the joiner a policy you can explain in one sentence. If you need a timeout, read the JDK 25 `Configuration` documentation rather than copying older snippets: the preview changed.

## Closing

Sixteen years of backend systems taught me that the hardest bugs are not in the code you wrote but in the work you did not know was still running. Structured concurrency does not make that work faster. It makes it impossible to forget.

How many orphaned `Future`s do you think are running right now in the services you maintain?

## References

- [JEP 505: Structured Concurrency (Fifth Preview)](https://openjdk.org/jeps/505)
- [Structured Concurrency guide, JDK 25](https://docs.oracle.com/en/java/javase/25/core/structured-concurrency.html)
- [JEP 453: Structured Concurrency (Preview), JDK 21](https://openjdk.org/jeps/453)
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)
- [Companion examples](https://github.com/eduardolujan/java-examples)
