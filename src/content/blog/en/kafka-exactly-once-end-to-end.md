---
title: "Exactly-once is a property of the whole pipeline, not of your producer"
description: "A practical guide to Kafka delivery guarantees: idempotent producers, transactions, read_committed, rebalances and the idempotent sink you still need."
pubDate: 2026-11-18
lang: en
tags: ["Apache Kafka", "Distributed Systems", "Software Architecture", "Java"]
draft: false
---

## What `enable.idempotence=true` actually guarantees

Setting `enable.idempotence=true` gives the producer a PID and a per-partition sequence number. The broker rejects a retry whose sequence it has already written. Within one producer session, on one partition, duplicates from network retries disappear.

That is a transport guarantee. It dies with the process.

Restart and the producer gets a new PID, sequence back at zero; the broker has no link to the old incarnation. A record written before a crash, its acknowledgement lost, is retried as new. Two rows at the sink. No producer knob fixes this: the producer cannot see the sink.

`transactional.id` survives restarts, which makes fencing possible, but covers only Kafka writes and offset commits. It knows nothing about your HTTP call or your `INSERT`. End-to-end exactly-once is a pipeline property. Kafka sells you the middle segment.

## Producer settings that matter

`acks=all` is the only defensible value for data you cannot rebuild. The slowest in-sync replica sets the pace, so throughput falls under replication lag.

`retries` defaults to `Integer.MAX_VALUE`; `delivery.timeout.ms` (120000) is the deadline that stops them, and a send that exceeds it fails in the callback. Bound the deadline and handle that failure.

`max.in.flight.requests.per.connection` is the ordering footgun. Above one, a retry can reorder records unless idempotence is on. With idempotence, sequence numbers keep order safe up to five. Idempotence also sets `acks=all` and `retries=MAX`; I still write both out. The cost is a little broker state per producer.

```yaml
# producer
acks: all
enable.idempotence: true
delivery.timeout.ms: 120000
request.timeout.ms: 30000
max.in.flight.requests.per.connection: 5
linger.ms: 10
compression.type: lz4

# consumer
isolation.level: read_committed
enable.auto.commit: false
max.poll.records: 200
partition.assignment.strategy: org.apache.kafka.clients.consumer.CooperativeStickyAssignor
```

## Transactions, and the stable-offset tax

`initTransactions()` registers the `transactional.id` with the coordinator and bumps its epoch. An older producer holding the same ID is fenced on its next write: `ProducerFencedException`. That stops a zombie on a paused VM from committing stale work.

Then poll, `beginTransaction()`, send, `sendOffsetsToTransaction(offsets, groupMetadata)`, `commitTransaction()`. Records and offsets land together or not at all.

`read_committed` consumers never see an open or aborted transaction. They also cannot advance past the last stable offset while one is open. My default is one transaction per aggregate mutation, bounded by one poll batch. Not per record, and certainly not per hour.

```java
try (var producer = new KafkaProducer<String, OrderEvent>(producerProps());
     var consumer = new KafkaConsumer<String, OrderEvent>(consumerProps())) {

    producer.initTransactions();
    consumer.subscribe(List.of("orders.in"));

    while (running) {
        ConsumerRecords<String, OrderEvent> batch = consumer.poll(Duration.ofMillis(500));
        if (batch.isEmpty()) continue;

        producer.beginTransaction();
        try {
            for (ConsumerRecord<String, OrderEvent> record : batch) {
                OrderEvent enriched = enrich(record.value());
                producer.send(new ProducerRecord<>("orders.enriched", record.key(), enriched));
            }
            producer.sendOffsetsToTransaction(offsetsOf(batch), consumer.groupMetadata());
            producer.commitTransaction();
        } catch (RuntimeException e) {
            producer.abortTransaction();
            throw e;
        }
    }
}
```

```mermaid
sequenceDiagram
    participant C as Consumer
    participant P as Transactional producer
    participant TC as Transaction coordinator
    participant K as Kafka log
    participant R as read_committed consumers
    C->>C: poll() batch
    C->>P: beginTransaction()
    P->>K: send(transformed records)
    C->>TC: sendOffsetsToTransaction(offsets)
    C->>P: commitTransaction()
    TC->>K: commit marker
    K-->>R: records visible only after the commit marker
```

Coordinator round trips and marker records add overhead. The real cost is the stable-offset barrier: a transaction open for thirty seconds delays every reader behind it. I have seen an hour batched into one transaction. Keep them short.

A transactional `ProducerFactory` plus `@Transactional` on the listener is a consume-transform-produce unit; the container commits offsets through the transaction manager. Keep `transactional.id` unique per instance, since a shared ID fences itself.

```java
@Bean
ProducerFactory<String, OrderEvent> producerFactory() {
    return new DefaultKafkaProducerFactory<>(Map.of(
            ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, "broker:9092",
            ProducerConfig.TRANSACTIONAL_ID_CONFIG, "orders-enricher-1",
            ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true,
            ProducerConfig.ACKS_CONFIG, "all"));
}

@KafkaListener(topics = "orders.in", groupId = "orders-enricher")
@Transactional
public void onOrder(ConsumerRecord<String, OrderEvent> record) {
    kafkaTemplate.send("orders.enriched", record.key(), enrich(record.value()));
}
```

## Consumers are where the guarantee dies

At-least-once is the default reality, transactions or not. Commit after processing, crash in between, replay. Rebalance mid-batch, and the new owner starts from the last committed offset. Write to PostgreSQL and then commit: a window. Commit first: data loss.

| Guarantee | Commit point | Failure behaviour | Cost |
| --- | --- | --- | --- |
| At-most-once | Before processing | Messages lost on crash | Lowest latency, no dedup state |
| At-least-once | After processing | Duplicates on crash or rebalance | Dedup required at the sink |
| Effectively-once | After processing plus an idempotent write | Duplicates absorbed, not prevented | Unique keys or dedup table, transaction latency |

An idempotent sink is the answer I trust. Natural key plus upsert or unique constraint. `INSERT ... ON CONFLICT (order_id) DO NOTHING` is a perfectly good exactly-once strategy. Where there is no natural key, keep a dedup table keyed by `(consumer_group, topic, partition, offset)` or a business event ID, written in the same database transaction as the effect. Ugly, but it works.

## Rebalances manufacture duplicates

Cooperative sticky assignment avoids the stop-the-world revoke. It does not avoid replay. Static membership with `group.instance.id` stops a rolling restart from rebalancing at all, provided the instance returns within `session.timeout.ms`.

`max.poll.interval.ms` against `max.poll.records` is the setting that bites. A batch slower than the interval marks the consumer dead, the group rebalances, and the same records go to another instance while the first handler is still writing. Lower `max.poll.records`; I start at 200 and measure. Raise the interval only if the handler truly needs minutes, and then ask why it does.

## Keys decide the ordering scope

Ordering is per partition. Not per topic. The same order on two partitions reaches two consumers and downstream state moves backwards. Key by `orderId` or `accountId`; the scope is exactly that key.

Hot partitions are the price: one dominant tenant, one partition doing all the work. Salting spreads load and destroys per-entity ordering. Pick the invariant before the key. Changing `num.partitions` remaps keys unless you write a custom partitioner, so treat it as contract, not a tuning knob.

## Retries that do not become an outage

Blocking retries inside the listener hold the partition. Every key behind the poison record waits. A retry topic with backoff keeps the main consumer moving, at the cost of another ordering scope.

Bound the attempts and put the count in a header. DLQ after N, alert on depth, never auto-replay into the main topic. Permanent failures get parked, transient ones retry, and that distinction belongs in code.

## Schema changes break consumers, not producers

`BACKWARD` lets new consumers read old data. `FORWARD` lets old consumers read new data. `FULL` requires both, and that is where I would put a shared topic. Backward is a default, not a policy.

Deleting a field is backwards-compatible for a new consumer and breaking for an old one that still reads it. Add optional, migrate readers, stop writing, wait a release, then delete. Two releases minimum.

Avro is compact and registry-native, at the cost of generated classes. Protobuf handles field numbers and cross-language clients well, though its default-value semantics surprise people. JSON Schema is readable and under-specified.

## What I watch

Lag per partition, because group-level lag hides a stuck partition inside a healthy average. Rebalance rate and duration. Producer retry rate. Transaction abort rate and commit latency: a climbing abort rate means contention or fencing, and both mean duplicates downstream. Alert on lag growth, not a fixed number that is wrong at 3am.

## What I'd do next

Turn on idempotence and `acks=all` everywhere, then stop trusting them for end-to-end guarantees. Add the idempotent sink, because that is the part the broker cannot do for you. Shorten the transactions. Check `max.poll.records` against your worst handler. Put per-partition lag on a dashboard before the next incident.
