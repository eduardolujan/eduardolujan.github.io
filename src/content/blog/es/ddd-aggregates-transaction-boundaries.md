---
title: "Los agregados son límites de transacción, no mapeos de tablas"
description: "Cómo dimensionar agregados por invariantes, mantener una transacción por agregado y llevar la consistencia entre agregados a eventos de dominio y al patrón outbox."
pubDate: 2026-11-24
lang: es
tags: ["Domain-Driven Design", "Software Architecture", "Distributed Systems", "Java"]
draft: false
---

## Nombra el invariante y traza la línea

Un agregado es el conjunto mínimo de objetos consistente en cada commit. Nombra la regla. Si dos transacciones concurrentes la rompen en filas distintas, esas filas van juntas. Si ninguna regla las cruza, no.

«El total de una factura es la suma de sus líneas» mete las líneas dentro de `Invoice`. «Un pedido apunta a un cliente» es una referencia, no un invariante.

Si la frase necesita «y además», hay dos agregados o una regla indefendible.

## Identidad, no grafos de objetos

Guarda `CustomerId`, no `Customer`. Un `@ManyToOne` entre raíces parece inocente en un diagrama. Hibernate arrastra estado ajeno al contexto, el dirty checking vuelca entidades que solo leíste y el commit falla porque otro actualizó una fila. Eso es una transacción distribuida disfrazada de una sola base.

Pon un campo `Customer` en `Order` y alguien escribirá `order.getCustomer().setCreditLimit(...)`. El límite se disuelve sin una decisión.

Identificador como objeto valor, clave foránea normal. La integridad referencial está bien; la navegación no. Borrar un cliente es un caso de uso, no `CascadeType.REMOVE`.

## Una transacción por agregado

Por defecto uso una transacción por agregado; un caso de uso que toca tres hace commit de cada uno. Un `@Transactional` que carga tres raíces y las guarda juntas es un commit distribuido sin coordinador. Luego una se mueve y la transacción es una mentira.

Cambia un agregado, escribe el evento en el mismo commit, deja que un relay publique y que el consumidor aplique la consecuencia en su transacción. La consistencia es eventual, acotada por el relay y los reintentos. Haz de ese límite una decisión de negocio, no un default del scheduler.

### El outbox es la solución aburrida

Publicar dentro de la transacción es una doble escritura. El commit funciona y el envío falla, o viceversa. Estado y eventos divergen. El outbox hace del evento una fila de la misma transacción. Un relay consulta, publica y marca. Entrega al menos una vez: los consumidores deduplican por id de evento.

El servicio escribe `InvoiceIssued` en el outbox de esa transacción.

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

Nombra los eventos como hechos en pasado, con identificadores y carga mínima. Una entidad dentro de un evento es un cambio de esquema esperando a dolerte.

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

## Devuelve el comportamiento a donde están los datos

Un modelo anémico con capa de servicio es código procedural. Las entidades tienen setters, el servicio un guion sobre getters y los invariantes viven en `if` por cada entrada. Luego un job nocturno escribe esas filas y se salta una comprobación.

Lleva el comportamiento al dueño: `invoice.issue(clock)`, no `invoiceService.issue(invoice)`. El servicio carga, invoca y hace commit.

Los objetos valor hacen lo mismo con valores simples. Valida en el constructor compacto y un `Money`, `EmailAddress` o `DateRange` inválido no puede existir. Records inmutables, `@Embeddable` y `@Embedded` para que las columnas sigan siendo consultables.

No en todas partes: una tabla de dos columnas no necesita fábrica.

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

## Repositorios, adaptadores y otros bordes

Un repositorio por raíz de agregado, interfaz de colección: `add`, `remove`, `byId`, a veces `nextId`. Nada de `Pageable` en el dominio ni consultas derivadas con nombre de columna. Una pantalla que une cuatro agregados necesita un modelo de lectura.

DTO y enums externos se quedan en el adaptador. Deja que `PAYMENT_ST_02` entre en tu dominio y cada consumidor dependerá de nombres ajenos. La siguiente migración toca todo en vez de un mapper.

## Cuándo está justificada una saga

La orquestación pone la secuencia en un coordinador. Más fácil de depurar, acoplada a cada participante. La coreografía es eventos: menos acoplamiento, pero el flujo solo existe sumando suscripciones. Por eso se dibuja en una pizarra y nadie responde «¿dónde está el pedido 4182?».

Las compensaciones no son rollbacks. No puedes desenviar un correo, pero sí mandar una corrección, reembolsar o liberar una reserva. Haz cada una idempotente. Clave de idempotencia en cada comando, restricción única en la base: un reenvío es un no-op, no un segundo reembolso.

| Aspecto | Un agregado | Saga |
| --- | --- | --- |
| Consistencia | Inmediata, ACID | Eventual, acotada por relay y reintentos |
| Complejidad | Un lock, un commit | Máquina de estados, reintentos, deduplicación, compensación |
| Gestión de fallos | Rollback automático | Acciones compensatorias y reparación manual |
| Cuándo usarla | Los invariantes viven en un agregado | Una regla cruza varios agregados |

## Modos de fallo

Un agregado por tabla es CRUD con etiqueta DDD. Un agregado dios serializa escrituras. Un `@Transactional` entre agregados esconde un commit distribuido. Publicar eventos antes del commit deja que los consumidores actúen sobre estado revertido. Cargar perezosamente fuera del límite se convierte en un plan N+1.

## Pruebas que no arrancan Spring

Construye el agregado, llama al comportamiento, verifica estado y excepción. Sin contexto, sin mocks. Un agregado que necesita un contenedor para probar invariantes depende de cosas que no debería.

Una prueba de integración por repositorio: guarda, limpia el contexto, carga, comprueba objetos valor embebidos y el ida y vuelta de `@Version`. Base real, no H2; los fallos interesantes están en el mapeo. Añade una prueba de serialización por evento.

## Lo que haría después

Toma un «agregado» mapeado uno a uno a una tabla y nombra su invariante. Si no puedes, es CRUD y las reglas viven en el servicio que lo rodea. Muévelas o admite que no existen.

La lista: una transacción por agregado, identificadores en vez de grafos, la fila de outbox en el mismo commit, deduplicación en el consumidor, tipos externos en el borde, pruebas sin Spring. Nada es ingenioso. Mantiene el modelo honesto seis meses después.
