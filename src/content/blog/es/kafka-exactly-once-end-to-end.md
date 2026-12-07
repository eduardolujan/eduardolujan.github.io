---
title: "Exactly-once es una propiedad de todo el pipeline, no de tu productor"
description: "Guía práctica de garantías de entrega en Kafka: productores idempotentes, transacciones, read_committed, rebalances y el sink idempotente que igual necesitas."
pubDate: 2026-11-18
lang: es
tags: ["Apache Kafka", "Distributed Systems", "Software Architecture", "Java"]
draft: false
---

## Qué garantiza realmente `enable.idempotence=true`

`enable.idempotence=true` da al productor un PID y una secuencia por partición. El broker rechaza un reintento cuya secuencia ya escribió. Dentro de una sesión y partición, los reintentos de red no duplican.

Es una garantía de transporte. Muere con el proceso.

Al reiniciar, el productor estrena PID y secuencia; el broker no relaciona ambas encarnaciones. Un registro escrito antes del fallo, con la confirmación perdida, se reintenta como nuevo. Dos filas en el sink. Ningún ajuste del productor lo evita: el productor no ve el sink.

`transactional.id` sobrevive a los reinicios y permite el fencing, pero solo cubre escrituras y offsets en Kafka. No sabe nada de tu llamada HTTP ni de tu `INSERT`. El exactly-once de extremo a extremo es del pipeline; Kafka solo cubre el tramo central.

## Los ajustes del productor que importan

`acks=all` es el único valor defendible para datos que no puedes reconstruir. La réplica más lenta marca el ritmo; el throughput cae con el retraso de replicación.

`retries` vale `Integer.MAX_VALUE` por defecto; `delivery.timeout.ms` (120000) es el plazo que los corta, y un send que lo supera falla en el callback. Acota el plazo y maneja ese fallo.

`max.in.flight.requests.per.connection` es la trampa de ordenación. Por encima de uno, un reintento puede reordenar salvo con idempotencia activa. Con ella, las secuencias mantienen el orden hasta cinco. La idempotencia también fija `acks=all` y `retries=MAX`; los escribo igualmente. Cuesta un poco de estado en el broker por productor.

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

## Transacciones y el impuesto del offset estable

`initTransactions()` registra el `transactional.id` en el coordinador y sube su epoch. Un productor antiguo con el mismo ID queda fenced en su siguiente escritura: `ProducerFencedException`. Eso frena a un zombi.

Después: poll, `beginTransaction()`, send, `sendOffsetsToTransaction(offsets, groupMetadata)`, `commitTransaction()`. Registros y offsets se confirman juntos o nada.

Los consumidores `read_committed` no ven transacciones abiertas ni abortadas. Tampoco avanzan más allá del último offset estable mientras una siga abierta. Por defecto: una transacción por mutación de agregado, acotada a un lote de poll. Ni por registro ni por hora.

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

Las idas y vueltas al coordinador y los marcadores cuestan. El coste real es la barrera del offset estable: una transacción abierta treinta segundos retrasa a todos los lectores de detrás. Que sean cortas.

Un `ProducerFactory` transaccional más `@Transactional` en el listener forman una unidad consume-transform-produce; el contenedor confirma los offsets. Mantén `transactional.id` único por instancia: compartido, se hace fencing a sí mismo.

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

## El consumidor es donde muere la garantía

At-least-once es la realidad por defecto. Confirmas tras procesar, el proceso cae, replay. Rebalance a mitad de lote: el nuevo dueño arranca del último offset confirmado. Escribes en PostgreSQL y luego confirmas: ventana. Confirmas primero: pérdida de datos.

| Garantía | Punto de confirmación | Comportamiento ante fallo | Coste |
| --- | --- | --- | --- |
| At-most-once | Antes de procesar | Se pierden mensajes al caer | Menor latencia, sin estado de deduplicación |
| At-least-once | Después de procesar | Duplicados al caer o rebalancear | Deduplicación obligatoria en el sink |
| Effectively-once | Después de procesar y escribir de forma idempotente | Los duplicados se absorben, no se evitan | Claves únicas o tabla de dedup, latencia de transacción |

Un sink idempotente es la respuesta en la que confío. Clave natural más upsert o restricción única. `INSERT ... ON CONFLICT (order_id) DO NOTHING` es una estrategia exactly-once válida. Sin clave natural, una tabla de dedup con `(consumer_group, topic, partition, offset)` o un ID de evento, escrita en la misma transacción que el efecto. Feo, pero funciona.

## Los rebalances fabrican duplicados

Cooperative sticky evita la revocación stop-the-world; no evita el replay. La pertenencia estática (`group.instance.id`) evita el rebalance en un reinicio gradual, si la instancia vuelve dentro de `session.timeout.ms`.

`max.poll.interval.ms` contra `max.poll.records` es el ajuste que muerde. Un lote más lento que el intervalo declara muerto al consumidor; el grupo rebalancea y los mismos registros van a otra instancia mientras el primer handler sigue escribiendo. Baja `max.poll.records`; empiezo en 200 y mido. Sube el intervalo solo si el handler necesita minutos.

## La clave decide el ámbito de ordenación

La ordenación es por partición. No por topic. El mismo pedido en dos particiones llega a dos consumidores; el estado aguas abajo retrocede. Usa `orderId` o `accountId` como clave; el ámbito es exactamente esa clave.

Las particiones calientes son el precio: un inquilino dominante, una partición haciendo todo el trabajo. El salting reparte carga y rompe el orden. Elige el invariante antes que la clave. Cambiar `num.partitions` reasigna claves salvo que escribas un particionador propio, así que trátalo como contrato.

## Reintentos que no acaban en caída

Los reintentos bloqueantes en el listener retienen la partición. Todas las claves detrás del mensaje venenoso esperan. Un topic de reintentos con backoff mantiene vivo al consumidor principal.

Acota los intentos y guarda el contador en una cabecera. DLQ tras N, alerta por profundidad, nunca replay automático al topic principal. Los fallos permanentes se aparcan; los transitorios se reintentan. Esa distinción vive en el código.

## Los cambios de esquema rompen consumidores, no productores

`BACKWARD`: consumidores nuevos leen datos antiguos. `FORWARD`: consumidores antiguos leen datos nuevos. `FULL` exige ambas; ahí pondría un topic compartido. Backward es un valor por defecto, no una política.

Borrar un campo es compatible para un consumidor nuevo y rompe al antiguo que aún lo lee. Añade opcional, migra lectores, deja de escribir, espera una versión y borra.

Avro es compacto y nativo del registry, a cambio de clases generadas. Protobuf maneja bien los números de campo y los clientes de varios lenguajes, aunque sus valores por defecto sorprenden. JSON Schema se lee fácil y especifica poco.

## Lo que vigilo

Lag por partición, porque el lag agregado esconde particiones atascadas. Tasa y duración de rebalances. Tasa de reintentos del productor. Tasa de abortos de transacción y latencia de commit: si suben hay contención o fencing, y ambas producen duplicados aguas abajo. Alerta sobre el crecimiento del lag, no sobre un número fijo que falla a las 3 de la mañana.

## Qué haría después

Activar idempotencia y `acks=all` en todas partes, y dejar de confiar en ellas para la garantía de extremo a extremo. Añadir el sink idempotente, porque esa parte el broker no puede hacer por ti. Acortar las transacciones. Revisar `max.poll.records` contra el peor handler. Poner el lag por partición en un panel antes del siguiente incidente.
