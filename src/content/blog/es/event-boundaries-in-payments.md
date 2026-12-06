---
title: "Dónde va realmente el límite: pagos dentro de un monolito modular"
description: "Una nota de trabajo sobre cómo elegir límites de dominio cuando el flujo de pagos atraviesa varias bases, un core legacy y tu propia guardia."
pubDate: 2026-11-20
lang: es
tags: ["Software Architecture", "Domain-Driven Design", "Fintech"]
draft: true
---

> **Borrador.** Este es un ejemplo de pipeline, no un artículo publicado. Existe para validar títulos, bloques de código, diagramas Mermaid y la tabla de contenidos. Publicar solo tras revisión.

## La restricción

En pagos, el límite que trazas es el límite por el que te van a llamar. Un servicio que es dueño de "pagos" pero lee tres esquemas ajenos no es un límite: es un join distribuido con saltos de red extra.

```java
@Transactional
public void confirm(PaymentId id) {
    var payment = payments.lock(id);
    payment.confirm();
    events.publish(new PaymentConfirmed(id));
}
```

### Lo que realmente sirvió

1. Un dueño por agregado.
2. Eventos publicados después del commit, nunca dentro del lock.
3. Claves de idempotencia persistidas con la transacción, no en memoria.

## Forma de la migración

```mermaid
flowchart LR
  A[Core legacy] -->|CDC| B[Interceptor de eventos]
  B --> C[Monolito modular]
  C --> D[(PostgreSQL)]
```

Lo interesante no es el diagrama. Son los seis meses en los que ambos caminos tienen que coincidir.
