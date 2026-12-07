---
title: "Aggregates are transaction boundaries, not table mappings"
description: "How to size aggregates by invariants, keep one transaction per aggregate, and move cross-aggregate consistency to domain events and the outbox pattern."
pubDate: 2026-11-24
lang: en
tags: ["Domain-Driven Design", "Software Architecture", "Distributed Systems", "Java"]
draft: false
---

## Name the invariant, then draw the line

An aggregate is the smallest set of objects consistent at every commit. Name the rule. If two concurrent transactions can break it on different rows, those rows belong together. If no rule spans them, they do not.

"An invoice total equals the sum of its lines" puts the lines inside `Invoice`. "An order references a customer" is a reference: the customer can move house while the order is placed.

When the sentence needs "and also", you have two aggregates or a rule nobody would defend.

## Identity, not object graphs

Store `CustomerId`, not `Customer`. A `@ManyToOne` between roots looks fine on a diagram. Hibernate drags unrelated state into the persistence context, dirty checking flushes entities you only read, and the commit fails because somebody else updated a row. That is a distributed transaction in a single-database costume.

Give `Order` a `Customer` field and someone writes `order.getCustomer().setCreditLimit(...)`. The boundary dissolves without a decision.

Value object id, plain foreign key column. Referential integrity is fine; navigation is not. Deleting a customer is a use case with a policy, not `CascadeType.REMOVE`.

## One transaction per aggregate

My default is one transaction per aggregate; a use case that touches three commits them one at a time. A `@Transactional` method that loads three roots and saves them together is a distributed commit with no coordinator. Then one moves and the transaction is a lie.

Change one aggregate, write the event in the same commit, let a relay publish, let the consumer apply the consequence in its own transaction. Consistency is eventual, bounded by relay interval and retry policy. Make that bound a business decision, not a scheduler default.

### The outbox is the boring fix

Publishing inside the transaction is a dual write. The commit succeeds and the publish fails, or the publish succeeds and the commit rolls back. State and events diverge, silently. The outbox makes the event a row in the same transaction. A relay polls, publishes and marks. Delivery is at least once, so consumers deduplicate on event id. Ordering holds per aggregate, nowhere else.

The service writes `InvoiceIssued` to the outbox in that transaction.

```java
@Entity
@Table(name = "outbox")
public class OutboxRecord {

    @Id private UUID id;
    private String aggregateType;
    private String aggregateId;
    private String eventType;
    @Column(columnDefinition = "jsonb") private String payload;
    private Instant occurredAt;
    private Instant publishedAt;

    static OutboxRecord of(DomainEvent event, String payload) {
        var record = new OutboxRecord();
        record.id = event.eventId();
        record.aggregateType = event.aggregateType();
        record.aggregateId = event.aggregateId();
        record.eventType = event.type();
        record.payload = payload;
        record.occurredAt = event.occurredAt();
        return record;
    }

    void markPublished(Instant now) {
        this.publishedAt = now;
    }
}

@Component
class OutboxRelay {

    private final OutboxRepository outbox;
    private final EventBroker broker;

    @Scheduled(fixedDelay = 500)
    @Transactional
    public void publishBatch() {
        for (var record : outbox.findUnpublished(100)) {
            broker.publish(record.eventType(), record.aggregateId(), record.payload());
            record.markPublished(Instant.now());
        }
    }
}
```

Name events as past-tense facts with identifiers and minimal payload. An entity in an event is a schema change waiting to hurt you.

```mermaid
sequenceDiagram
  participant I as Invoice
  participant DB as invoice + outbox
  participant R as Relay
  participant B as Broker
  participant P as Payment
  I->>DB: issue + insert outbox
  DB-->>R: poll
  R->>B: InvoiceIssued
  B->>P: InvoiceIssued
  P->>P: capture
```

## Put behaviour back where the data is

An anemic model plus a service layer is procedural code with extra steps. Entities get setters, the service becomes a script over getters, and invariants live in `if` statements across entry points. Then a nightly job writes the same rows and misses a check.

Move the behaviour to the owner: `invoice.issue(clock)`, not `invoiceService.issue(invoice)`. The service loads, invokes, commits.

Value objects do the same for single values. Validate in the compact constructor and an invalid `Money`, `EmailAddress` or `DateRange` cannot exist. Immutable records, `@Embeddable` and `@Embedded` so columns stay queryable. JSON blobs throw that away.

```java
@Embeddable
public record Money(BigDecimal amount, @Enumerated(EnumType.STRING) CurrencyCode currency) {

    public Money {
        Objects.requireNonNull(amount, "amount");
        Objects.requireNonNull(currency, "currency");
        if (amount.scale() > currency.fractionDigits()) {
            throw new IllegalArgumentException("amount exceeds currency scale");
        }
    }

    public Money plus(Money other) {
        if (!currency.equals(other.currency)) {
            throw new IllegalArgumentException("cannot add " + other.currency + " to " + currency);
        }
        return new Money(amount.add(other.amount), currency);
    }

    public static Money zero(CurrencyCode currency) {
        return new Money(BigDecimal.ZERO, currency);
    }
}

@Entity
public class Invoice {

    @EmbeddedId private InvoiceId id;
    @Embedded private Money total;
    @Enumerated(EnumType.STRING) private CurrencyCode currency;
    @ElementCollection private Set<InvoiceLine> lines = new HashSet<>();
    @Enumerated(EnumType.STRING) private InvoiceStatus status;
    private Instant issuedAt;

    public void addLine(InvoiceLine line) {
        requireDraft();
        lines.add(line);
        recalculate();
    }

    public void issue(Clock clock) {
        requireDraft();
        if (lines.isEmpty()) {
            throw new IllegalStateException("an invoice needs at least one line");
        }
        this.status = InvoiceStatus.ISSUED;
        this.issuedAt = clock.instant();
    }

    private void requireDraft() {
        if (status != InvoiceStatus.DRAFT) {
            throw new IllegalStateException("invoice is " + status);
        }
    }

    private void recalculate() {
        this.total = lines.stream()
            .map(InvoiceLine::amount)
            .reduce(Money.zero(currency), Money::plus);
    }
}
```

Do not do this everywhere. A two-column lookup table does not need a factory.

## Repositories, adapters, and other edges

One repository per aggregate root, collection-like: `add`, `remove`, `byId`, sometimes `nextId`. No `Pageable` in the domain, no Spring Data derived query named after a column. A screen joining four aggregates needs a read model.

External DTOs and enums stop at the adapter. Let `PAYMENT_ST_02` into your domain and every consumer depends on another organisation's naming. The next migration touches everything instead of one mapper.

## When a saga is actually warranted

Orchestration puts the sequence in one coordinator. Easier to debug, coupled to every participant. Choreography is events all the way down: less coupling, but the flow exists only in the sum of subscriptions. That is why people draw it on a whiteboard and still cannot answer "where is order 4182?".

Compensations are not rollbacks. You cannot un-send an email, but you can send a correction, refund or release a reservation. Make each idempotent. Idempotency key on every command, unique constraint in the database: a redelivery becomes a no-op, not a second refund.

| Concern | Single-aggregate transaction | Saga |
| --- | --- | --- |
| Consistency | Immediate, ACID | Eventual, bounded by relay and retry latency |
| Complexity | One lock, one commit | State machine, retries, deduplication, compensation |
| Failure handling | Automatic rollback | Compensating actions and manual repair |
| Use when | Invariants live inside one aggregate | A business rule spans several aggregates |

## Failure modes

An aggregate per table is CRUD with a DDD label. A god aggregate serialises every write. Cross-aggregate `@Transactional` hides a distributed commit. Events published before commit let consumers act on rolled-back state. Lazy loading past the boundary becomes an N+1 plan.

## Tests that do not boot Spring

Construct the aggregate, call the behaviour, assert state and exception. No context, no mocks. An aggregate needing a container to test invariants depends on things it shouldn't.

One integration test per repository: save, clear the persistence context, load, check embedded values and the `@Version` round trip. Real database, not H2; the failures worth catching live in the mapping. Add one event serialisation test.

## What I'd do next

Pick an "aggregate" that maps one-to-one to a table and name its invariant. If you cannot, it is a CRUD record and the rules live in the service around it. Move them, or admit there are none.

The checklist: one transaction per aggregate, identifiers instead of graphs, the outbox row in the same commit, dedupe on the consumer, external types at the edge, tests without Spring. None of it is clever. It keeps the model honest six months later.
