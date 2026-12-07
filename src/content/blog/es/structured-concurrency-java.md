---
title: "Concurrencia estructurada: cuando una tarea falla, sus hermanas deben morir"
description: "Un Future que falla deja a sus hermanos corriendo: cómo StructuredTaskScope confina el ciclo de vida de sus subtareas, propaga el fallo, cancela al resto y muestra la jerarquía en un thread dump."
pubDate: 2026-12-13T09:00:00Z
lang: es
tags: ["Java", "Virtual Threads", "Software Architecture"]
draft: false
---

## El Future que sobrevive a su padre

Un handler necesita un usuario y un pedido. Dos llamadas sin dependencia entre sí, así que las manda a un executor y las une. La búsqueda del usuario lanza una excepción. El handler la captura, devuelve un 500 y la petición termina.

Salvo que no termina. La llamada del pedido sigue corriendo, sigue ocupando un hilo, sigue hablando con una base de datos, y ya nadie espera su resultado. Compilé una versión mínima de este escenario y la corrí en JDK 21: el padre falla a los 200 ms y el hijo sigue imprimiendo durante un segundo más.

Eso no es una fuga de memoria. Es una fuga de tiempo de vida. Y es el resultado normal de combinar `ExecutorService` con `Future`.

## El problema es la forma del código

`Future` se diseñó para tareas cuyo resultado recogés después, quizá desde otro hilo, quizá nunca. No tiene noción de padre. Nada en la API dice que la consulta del pedido pertenece a la misma unidad de trabajo que la del usuario, así que cuando una falla no hay mecanismo que diga “el resto ya no sirve”.

Podés aproximarlo a mano: guardar los futures en una lista, capturar la excepción, llamar `cancel(true)` en cada uno y confiar en que todas las tareas respondan a la interrupción. En la práctica casi nadie arma la lista, y la cancelación nunca ocurre.

El fallo no es que el código esté mal escrito. El fallo es que el código no puede expresar la relación de la que depende.

## Qué hace realmente un scope

La concurrencia estructurada hace explícita esa relación. Una tarea abre un scope, bifurca subtareas dentro y las une como una unidad. El scope es un bloque léxico, normalmente un try-with-resources, y su contrato es simple: cuando el bloque termina, cada subtarea terminó, falló o fue cancelada. Ningún hilo sobrevive al scope.

El vocabulario importa:

| Término | Significado |
| --- | --- |
| Scope | La unidad que posee las subtareas. El hilo que lo abre es el dueño. |
| Fork | Inicia una subtarea. Por defecto corre en un hilo virtual nuevo. |
| Subtask | El handle de la tarea bifurcada, con estado (corriendo, exitosa, fallida). |
| Join | Espera hasta que se cumpla la política del scope. |
| Joiner | La política que decide cuándo dejar de esperar y con qué resultado. |

La política es donde está el diseño interesante. La default espera a que todas las subtareas tengan éxito o que cualquiera falle. Otros joiners pueden recolectar todos los resultados o quedarse con el primer éxito y cancelar el resto.

## La API en JDK 25

JEP 505 es el quinto preview, así que no es una API estable y los flags son obligatorios: `javac --release 25 --enable-preview`, `java --enable-preview`.

La forma de JDK 25 es más limpia que la que aprendí primero. `StructuredTaskScope` se abre con métodos fábrica estáticos en lugar de constructores públicos. El `open()` sin argumentos cubre el caso común. `join()` ahora devuelve el resultado o lanza, en vez de devolver el scope y dejarte llamar `throwIfFailed()`. `ShutdownOnFailure` y `ShutdownOnSuccess` desaparecieron, reemplazados por `Joiner`. Y los métodos imponen su propio orden: no podés bifurcar después de unir, y solo podés unir una vez.

Dos detalles se pasan por alto fácil. Las subtareas heredan los bindings de `ScopedValue` del dueño, lo que hace de scoped values y concurrencia estructurada una pareja natural. Y el thread dump en JSON muestra la jerarquía del scope, así que un dump no es solo una lista de hilos: los agrupa bajo la tarea que los bifurcó.

## Cinco previews, una lección

| JDK | JEP | Cambio |
| --- | --- | --- |
| 19-20 | 428, 437 | Incubadora |
| 21 | 453 | Preview; `fork` devuelve `Subtask` en vez de `Future` |
| 22-24 | 462, 480, 499 | Nuevos previews, refinamientos de API |
| 25 | 505 | Métodos fábrica, `Joiner`, `join()` devuelve o lanza |
| próximo | 525 | Sexto preview |

La lección no es que la API sea inestable. Es que la API se revisa en público, y cada revisión cambió algo real. El código escrito contra el preview de JDK 21 no compila en 25. Si lo adoptás, fijá la versión de JDK en el artículo, en el repo de ejemplos y en tus notas.

## El mismo handler, estructurado

```java
try (var scope = StructuredTaskScope.open()) {
    Subtask<String> user = scope.fork(() -> findUser());
    Subtask<String> order = scope.fork(() -> fetchOrder());
    scope.join();
    return new Response(user.get(), order.get());
}
```

La diferencia no es la cantidad de líneas. Es lo que pasa cuando `findUser` lanza: `join` cancela `fetchOrder`, el try-with-resources espera a que termine y la excepción sale como `FailedException`. El handler ya no puede volver con una hermana corriendo, porque no queda ninguna hermana.

Los ejemplos completos, con versiones exactas y comandos, están en el repositorio que los acompaña: [java-examples](https://github.com/eduardolujan/java-examples).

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

## Verlo en un thread dump

Cuando un scope se cuelga, el dump te dice qué subtarea está trabada y bajo qué padre:

```bash
jcmd <pid> Thread.dump_to_file -format=json dump.json
```

El scope aparece como un grupo con sus hilos bifurcados y sus stack traces. Compará eso con una lista plana de `pool-1-thread-7` y vas a entender por qué la jerarquía importa a las 3 de la mañana.

## Trade-offs

| Aspecto | Executor + Future | StructuredTaskScope | Reactivo |
| --- | --- | --- | --- |
| Ciclo de vida | Sin límite, manual | Confinado al bloque | Confinado a la suscripción |
| Cancelar al fallar | Manual | Según la política del joiner | Según el operador |
| Estilo | Bloqueante | Bloqueante | No bloqueante |
| Backpressure | Ninguno | Ninguno | Nativo |
| Observabilidad | Pools de hilos | Jerarquía de scopes | Diagnóstico de la cadena |
| Estado | Estable | Preview | Estable |

La comparación no es “cuál gana”. Responden preguntas distintas. La concurrencia estructurada es la mejor herramienta cuando tenés un fan-out bloqueante cuyas partes pertenecen juntas y querés que el fallo de una detenga a las demás. Reactivo sigue siendo la respuesta correcta para streams, backpressure y procesamiento de eventos de larga vida. Y `ExecutorService` sigue siendo válido para trabajo cuyo ciclo de vida es genuinamente independiente del llamador, como un job en background.

## Dónde deja de ayudar

La concurrencia estructurada no es un reemplazo universal. Para trabajo CPU-bound el scope no crea paralelismo más allá de tus núcleos, y los hilos virtuales no aceleran el cómputo. Si la tarea debe sobrevivir a la petición, el scope es la forma equivocada por definición, porque su contrato es unir antes de que termine el bloque. Streaming es otro desajuste: un scope une un conjunto finito de subtareas mientras un stream modela un flujo de eventos con backpressure. Y las librerías que dependen de suposiciones sobre `ThreadLocal` pueden comportarse distinto con hilos virtuales; el scope tampoco lo arregla.

## Errores que sigo viendo

1. Leer `subtask.get()` antes de `join()`.
2. Abrir el scope fuera del try-with-resources, o no cerrarlo.
3. Capturar `FailedException` y tragarla.
4. Bifurcar trabajo que usa otro executor y suponer que el scope lo controla.
5. Asumir que un `join` exitoso cancela las tareas restantes. No lo hace, salvo que tu joiner lo diga.
6. Llevar código preview a producción sin fijar el JDK y sin leer el próximo JEP.

## Un joiner es una política, no un flag

El `open()` sin argumentos te da la política que casi todos quieren: esperar a que todas las subtareas tengan éxito, o cancelar el resto apenas una falla. Pero el joiner es una interfaz, no un booleano. Eso significa que podés expresar políticas que antes exigían una subclase propia: recolectar todos los resultados exitosos e ignorar los fallos, devolver el primer éxito y cancelar los demás, o combinar los resultados en un objeto de dominio. Cada política responde a una pregunta de producto distinta. Un dashboard que puede mostrar datos parciales quiere todos los éxitos. Una búsqueda que necesita una respuesta quiere el primer éxito. Un checkout no quiere éxito parcial.

Hay una sutileza que conviene conocer: cuando una subtarea falla, su excepción no se lanza dentro de `fork()`. Queda guardada en la subtarea y aparece cuando el joiner decide el resultado o cuando llamás `get()`. Eso es lo que hace segura la cancelación: el scope puede cancelar a las hermanas sin perder el fallo original. También es la razón por la que tragarse la excepción después del `join` es un bug tan común.

## Consejos para producción

Tratalo como un experimento con retorno real: usalo en una rama, medí los thread dumps y los caminos de error, y no dependas de la API hasta que el JEP de concurrencia estructurada sea final. Mantené el scope lo más chico posible, siempre dentro de try-with-resources, y dale al joiner una política que puedas explicar en una frase. Si necesitás timeout, leé la documentación de `Configuration` de JDK 25 en vez de copiar snippets viejos: el preview cambió.

## Cierre

Dieciséis años de sistemas backend me enseñaron que los bugs más difíciles no están en el código que escribiste, sino en el trabajo que no sabías que seguía corriendo. La concurrencia estructurada no hace ese trabajo más rápido. Lo hace imposible de olvidar.

¿Cuántos `Future` huérfanos creés que están corriendo ahora mismo en los servicios que mantenés?

## References

- [JEP 505: Structured Concurrency (Fifth Preview)](https://openjdk.org/jeps/505)
- [Structured Concurrency guide, JDK 25](https://docs.oracle.com/en/java/javase/25/core/structured-concurrency.html)
- [JEP 453: Structured Concurrency (Preview), JDK 21](https://openjdk.org/jeps/453)
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)
- [Companion examples](https://github.com/eduardolujan/java-examples)
