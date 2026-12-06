---
title: "Where the boundary actually goes: payments inside a modular monolith"
description: "A working note on choosing domain boundaries when the payment flow spans several databases, a legacy core and your own on-call rotation."
pubDate: 2026-11-20
lang: en
tags: ["Software Architecture", "Domain-Driven Design", "Fintech"]
draft: true
---

> **Draft.** This is a pipeline example, not a published article. It exists to validate headings, code blocks, Mermaid diagrams and the table of contents. Publish only after review.

## The constraint

In payments, the boundary you draw is the boundary you will be paged for. A service that owns "payments" but reads three other schemas is not a boundary — it is a distributed join with extra network hops.

```java
@Transactional
public void confirm(PaymentId id) {
    var payment = payments.lock(id);
    payment.confirm();
    events.publish(new PaymentConfirmed(id));
}
```

### What actually helped

1. One owner per aggregate.
2. Events published after commit, never inside the lock.
3. Idempotency keys stored with the transaction, not in memory.

## Migration shape

```mermaid
flowchart LR
  A[Legacy core] -->|CDC| B[Event interceptor]
  B --> C[Modular monolith]
  C --> D[(PostgreSQL)]
```

The interesting part is not the diagram. It is the six months where both paths must agree.
