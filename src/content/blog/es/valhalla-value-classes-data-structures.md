---
title: "Cómo Valhalla podría cambiar las estructuras de datos de Java"
description: "Qué previsualiza realmente el JEP 401 en JDK 28 y qué cambia para el aplanado, los nulos, las claves de mapas y el sueño de un ArrayList<Point> contiguo."
pubDate: 2026-12-11T09:00:00Z
lang: es
tags: ["Java", "JVM", "Software Architecture"]
draft: false
---

## El preview que por fin llegó

Llevo tanto tiempo esperando Valhalla que dejé de contar los prototipos. Lo que cambió este año es que el JEP 401, Value Objects (Preview), está integrado en JDK 28. JDK 28 está en la primera fase de estabilización y tiene fecha de disponibilidad general: 9 de marzo de 2027. Eso no significa que debas llevarlo a producción. Una funcionalidad en preview es experimental por definición: necesita `--enable-preview` al compilar y al ejecutar, y los class files de preview quedan atados a la versión que los generó. Pero sí significa que por fin podemos discutir las consecuencias sobre las estructuras de datos con algo concreto por delante.

## La identidad es el campo oculto

Cada objeto Java de hoy carga con algo que ninguna declaración menciona: identidad. Es lo que hace que `==` sea una comparación de punteros, lo que le da un monitor a `synchronized` y lo que devuelve `System.identityHashCode`. Nuestras estructuras de datos se apoyan en ella. Los mapas hash usan `==` como atajo antes de `equals`, `IdentityHashMap` existe para exponer la distinción, y `WeakHashMap` le da un tiempo de vida a la identidad de una clave.

Un objeto de valor es inmutable e intercambiable. Dos instancias con los mismos valores de campo son indistinguibles, y `==` lo dice. Se declara con el modificador `value`, que vuelve final la clase y sus campos. Los records son el encaje natural:

```java
// JDK 28 preview: javac --release 28 --enable-preview Demo.java
// ejecutar: java --enable-preview Demo

value record Point(int x, int y) { }
```

Con el preview activo, treinta clases de la plataforma pasan a ser clases de valor: los envoltorios de primitivos, la familia `Optional` y varios tipos de `java.time`. `String` no, porque su API y su implementación todavía dependen de la identidad. Esa lista es un buen mapa del espacio de diseño: contenedores pequeños e inmutables.

## Qué te da realmente JDK 28

Lo interesante no es la sintaxis. Es que una referencia ya no tiene que ser un puntero. La JVM puede codificar un objeto de valor directamente en un campo o en un elemento de array, lo que el JEP llama aplanado de referencias (reference flattening), o mantener sus campos en registros y variables locales, lo que llama escalarización de referencias. Ninguna de las dos cosas se pide. Son optimizaciones que la JVM aplica cuando puede demostrar que el tipo estático es una clase de valor concreta.

| Pieza | Estado en JDK 28 |
| --- | --- |
| Objetos de valor (JEP 401) | Preview |
| Aplanado de campos y arrays | Mejor esfuerzo, limitado por tamaño |
| Escalarización | Mejor esfuerzo, solo con C2 |
| Tipos restringidos a no nulos (`Point!`) | JEP en borrador, sin versión objetivo |
| Genéricos especializados | Trabajo futuro |

Esa condición de tipo estático es la que más me importa. Un campo de tipo `Object`, una interfaz o un `T` genérico son polimórficos, así que la JVM tiene que usar la codificación de referencia ordinaria. `Integer[]` se puede aplanar; `Object[]` no. El aplanado además tiene que respetar la atomicidad. Un campo mutable o un elemento de array debe leerse y escribirse de forma atómica, así que los datos más una marca de nulo tienen que caber en una palabra atómica, normalmente 64 bits. Un `Point` con dos campos `int` ya ocupa 64 bits de datos; añade la marca de nulo y deja de caber. Por eso un `Point[]` anulable puede quedarse como un array de punteros. Decide la JVM, y los detalles dependen de la implementación.

```mermaid
flowchart TD
    A["Referencia a un objeto de valor"] --> B{"¿El tipo estático es una clase de valor concreta?"}
    B -- "No: Object, T, interfaz" --> C["Objeto en heap más puntero<br/>sin aplanado"]
    B -- "Sí" --> D{"¿Dónde se almacena?"}
    D -- "Variable local o parámetro" --> E["Escalarizado tras C2<br/>sin asignación cuando se optimiza"]
    D -- "Campo o elemento de array" --> F{"¿Datos más marca de nulo caben<br/>en una palabra atómica?"}
    F -- "Sí" --> G["Aplanado: campos en línea<br/>sin cabecera ni puntero"]
    F -- "No" --> H{"¿Campo final estrictamente inicializado<br/>de una clase de valor?"}
    H -- "Sí" --> I["Aplanado no atómico posible"]
    H -- "No" --> C
```

El caso del campo de una clase de valor merece un comentario. Sus campos no cambian después de construirse, así que no hay escritura concurrente con la que competir, y JDK 28 puede aplanar ahí más datos que en un campo mutable. La escalarización es otra historia: no tiene límite de tamaño, pero solo ocurre cuando C2 compila el método. Durante el calentamiento sigues asignando, y las lecturas de campos aplanados pueden asignar temporalmente. No es motivo para descartar la funcionalidad; es motivo para medir cargas reales en lugar de confiar en un microbenchmark que arranca después del calentamiento.

## La pregunta de ArrayList<Point>

Aquí quiero ser preciso, porque "Valhalla hace que `ArrayList<Point>` sea contiguo" es la frase que más veo repetida, y no es lo que hace JDK 28. `ArrayList` guarda un `Object[]`. El tipo de elemento que ve la JVM es `Object`, así que cada elemento es una referencia. Los objetos `Point` no tienen identidad, pero la lista sigue siendo un array de punteros hacia ellos.

Lo que sí puedes conseguir es `Point[]`, cuyo tipo de componente es concreto. Para que `ArrayList<Point>` guarde los puntos en línea, la JVM tiene que instanciar la clase genérica para `Point`, de modo que el array interno sea `Point[]`. Eso son genéricos especializados, que Valhalla enumera como un conjunto de funcionalidades aparte: la JVM paramétrica. No está en JDK 28. Los objetos de valor son un requisito para ese futuro, no todo el futuro.

El nulo es la segunda pieza que falta. Un objeto de valor sigue siendo un tipo de referencia y puede ser null, lo que sorprende a quien asume que "valor" significa "primitivo". Toda codificación aplanada anulable gasta bits en una marca de nulo, y esos bits cuentan contra la palabra atómica. Los tipos restringidos a no nulos, escritos `Point!`, excluirían null y permitirían a la JVM eliminar la marca. Son JEPs en borrador, 8316779 y 8303099, y no están dirigidos a JDK 28. El borrador también propone constructores implícitos e instancias cero para que los arrays de `Point!` tengan un valor por defecto. Nada de eso está en la vista previa.

## Optional, mapas y código sensible a la identidad

`Optional` está en la lista migrada, lo cual es curioso: el envoltorio pasa a ser un objeto de valor. Pero `Optional<Point>` sigue guardando su contenido en un campo de tipo borrado `Object`. El envoltorio mejora; lo que lleva dentro no. `OptionalInt` es el caso más interesante porque guarda un `int` directamente. La lección es que las clases de valor permiten escribir envoltorios pequeños que la JVM puede disolver. No derogan el borrado de tipos.

Los objetos de valor son claves razonables para un mapa siempre que `equals` y `hashCode` concuerden. En una clase de valor, el `Object.hashCode` heredado se calcula a partir de los campos, y `System.identityHashCode` está especificado para mezclar la clase junto con esos valores. Eso es coherente con la igualdad por estado, y cambia el significado del código basado en identidad. `HashMap` empieza la comparación de claves con `==`; en un objeto de valor eso ahora es una comparación profunda de campos, no una comprobación de puntero. El propio JEP advierte que `==` puede tardar un tiempo no acotado en árboles grandes de objetos de valor. `IdentityHashMap` no tiene un significado sensato para objetos de valor, y `WeakHashMap` aparece explícitamente como área problemática porque la semántica de referencias débiles se construye sobre la identidad.

La sincronización es la ruptura más clara. `synchronized (point)` es un error de compilación cuando el tipo estático es una clase de valor, y lanza `IdentityException` si amplías la referencia a `Object`. La vista previa añade `Objects.hasIdentity` e `IdentityException` para que puedas consultar y fallar de forma explícita en lugar de adivinar. `System.identityHashCode` sigue devolviendo algo estable para un estado dado, pero ya no es por instancia, y puede exponer valores de campos privados. Y `==` no es `equals`: dos subcadenas equivalentes pueden ser `equals` sin ser `==`, y distintos patrones de bits de `NaN` hacen visible la diferencia. Los arrays siguen siendo objetos con identidad aunque sus elementos sean objetos de valor.

## Migración y contrapartidas

Añadir o quitar `value` es compatible a nivel binario para una clase final con campos finales, pero la compatibilidad de comportamiento es otra pregunta. Audita todo lo que dependa de la unicidad de constructores, la sincronización, el hash por identidad, los mapas de identidad, la serialización o la reflexión profunda. Sobrescribe `equals` y `hashCode` antes de migrar. Marca como obsoletos los constructores públicos en favor de métodos de fábrica. Prueba también con class files antiguos: el JEP señala que el código compilado contra una clase de valor migrada sin preview puede no quedar del todo optimizado.

En concreto, recurriría a clases de valor para coordenadas, importes, rangos, identificadores envueltos sobre un primitivo y tipos de resultado pequeños. No las usaría para entidades con ciclo de vida, objetos que protegen estado mutable ni nada sobre lo que sincronice. La prueba no es "¿es inmutable?" sino "¿me importaría que dos instancias iguales fueran la misma instancia?". Si la respuesta es no, la identidad es equipaje accidental.

Mi valoración: el modelo mental vale más que cualquier benchmark ahora mismo. El aplanado es de mejor esfuerzo y está limitado por tamaño. La escalarización espera a C2. El código genérico todavía no gana nada. Los tipos restringidos a no nulos no están. Que sea una vista previa significa que la sintaxis aún puede cambiar. Pero la identidad nunca fue gratis; solo que nunca tuvimos que contabilizarla. Si hoy diseñara un tipo inmutable nuevo, lo haría final, con campos finales, y escribiría `equals` y `hashCode` como si `value` estuviera por llegar. No cuesta nada, y prepara la clase para el día en que añadir una palabra sea todo el cambio.

## References

- [JEP 401: Value Objects (Preview)](https://openjdk.org/jeps/401)
- [Project Valhalla](https://openjdk.org/projects/valhalla/)
- [Value Objects](https://openjdk.org/projects/valhalla/value-objects)
- [JEP draft 8316779: Null-Restricted Value Class Types (Preview)](https://openjdk.org/jeps/8316779)
- [JEP draft 8303099: Null-Restricted and Nullable Types (Preview)](https://openjdk.org/jeps/8303099)
- [JEP 539: Strict Field Initialization in the JVM (Preview)](https://openjdk.org/jeps/539)
- [JDK 28](https://openjdk.org/projects/jdk/28/)
- [JDK 28 early-access builds](https://jdk.java.net/28/)
