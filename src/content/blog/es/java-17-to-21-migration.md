---
title: "Java 17 a 21: una migración que sobrevive a producción"
description: "Guía pragmática de actualización: inventario de features, APIs eliminadas y degradadas, toolchains, trampas de hilos virtuales, cambios de GC y un despliegue por fases con rollback."
pubDate: 2026-12-03
lang: es
tags: ["Java", "JVM", "Migration"]
draft: false
---

## Por qué 21 merece el esfuerzo

Java 21 es LTS. También lo era 17, y esa es la razón menos interesante. Lo que importa afecta al código y al runtime: hilos virtuales (JEP 444), pattern matching para switch (JEP 441), record patterns (JEP 440), colecciones secuenciadas (JEP 431) y ZGC generacional (JEP 439). Las adiciones a `String`/`StringBuilder` — `indexOf` con rangos, `splitWithDelimiters`, `repeat` — eliminan métodos de utilidad.

Pattern matching es lo primero que uso: convierte una jerarquía sealed en algo que el compilador comprueba. ZGC generacional es el cambio silencioso: más barato en heaps con mucha asignación. Normalmente. Mídelo.

En preview en 21: plantillas de string (JEP 430), scoped values (JEP 446), concurrencia estructurada (JEP 453), patrones y variables sin nombre (JEP 443), la API FFM (JEP 442), la API vectorial (JEP 448). Los class files de preview están atados al JDK exacto. Fuera de producción.

## Primero el inventario, después el build

Yo empezaría por `jdeps`, no por el pom. Sobre el artefacto, `jdeps --jdk-internals` lista clases enlazadas a `sun.*`: fallos que aparecen en ejecución. `jdeprscan --release 21 --for-removal` encuentra APIs en la ruta de eliminación. `jdeps --multi-release 21` detecta código que solo resuelve en el runtime nuevo. Los árboles de fuentes mienten; los jars no.

Luego la matriz de dependencias: la mayoría de los fallos vienen de bytecode ajeno. Lombok debe ser reciente para abrir los paquetes de javac; una versión vieja falla en 21 antes de compilar tu código. Byte Buddy y ASM deben entender la versión 65 del class file. Un Byte Buddy viejo aparece como `Unsupported class file major version 65` en los tests de Mockito; un ASM viejo lanza en la misma clase. CGLIB está sin mantenimiento; deja que Spring Framework se ocupe de su fork. JNA, Netty y el driver JDBC necesitan versiones actuales.

Usa `--release 21`, no `source`/`target`: fija API y bytecode, así que un método eliminado rompe el build, no la primera petición.

## Las eliminaciones que muerden en ejecución

Los errores de compilación son baratos; los caros se esconden en librerías y caminos poco usados.

- `Thread.stop()`, `suspend()` y `resume()` lanzan `UnsupportedOperationException` desde JDK 20. Código viejo de scheduling los llama por reflexión; nada avisa hasta esa rama.
- El Security Manager está deprecado para eliminación (JEP 411); desde JDK 18, `System.setSecurityManager` lanza salvo que la JVM arranque con `-Djava.security.manager=allow`. Lo sustituyen controles del contenedor y del SO.
- La finalización está deprecada para eliminación (JEP 421, JDK 18). Los finalizers aún corren, pero existe `--finalization=disabled` y `finalize()` se va. Audita ficheros y memoria nativa; usa `Cleaner`.
- Los constructores `URL` están deprecados desde JDK 20; usa `URI.create(string).toURL()`.
- CLDR es la fuente de locale por defecto desde JDK 20. Cambian formatos de fecha, primer día de semana, símbolos de moneda y agrupamiento de dígitos. Los tests con cadenas formateadas fallan; los informes cambian de significado sin fallar. `-Djava.locale.providers=COMPAT` compra tiempo, no es una estrategia.
- El puerto x86 de 32 bits está deprecado para eliminación en 21 (JEP 449); `java.lang.Compiler` ya no existe. Borra cualquiera si aparece.

## Flags que desaparecen bajo tus pies

Los start scripts son arqueología. CMS se fue en JDK 14 (JEP 363); biased locking está obsoleto desde JDK 18. Siguen en scripts copiados. Los flags `-XX` eliminados abortan el arranque con "Unrecognized VM option". Los obsoletos como `-XX:+UseBiasedLocking` solo avisan; el aviso pasa de largo. `-XX:+PrintGCDetails`, `-XX:+PrintGC` y `-XX:+PrintGCTimeStamps` se eliminaron en JDK 9. Usa `-Xlog:gc*:file=gc.log:time,uptime,level,tags`.

G1 es el colector por defecto. `-XX:+UseZGC` funciona, pero ZGC generacional es opt-in en 21: `-XX:+UseZGC -XX:+ZGenerational`. El no generacional es el default en 21. Prueba ambos en un canario; el generacional suele ganar con mucha asignación, no en un heap grande. No copies tuning de G1 a ZGC. `-XX:MaxGCPauseMillis` no es un control de ZGC; dejarlo es una trampa.

## Toolchain fijo

Un toolchain elige el JDK; `release` fija la API y el bytecode. Quiero los dos, porque "todo el mundo tiene 21 instalado" no es una garantía de build.

```xml
<properties>
  <maven.compiler.release>21</maven.compiler.release>
</properties>

<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-toolchains-plugin</artifactId>
  <version>3.2.0</version>
  <configuration>
    <toolchains>
      <jdk><version>21</version></jdk>
    </toolchains>
  </configuration>
</plugin>
```

```kotlin
java {
    toolchain { languageVersion = JavaLanguageVersion.of(21) }
}
tasks.withType<JavaCompile>().configureEach {
    options.release.set(21)
}
```

Construye con `eclipse-temurin:21-jdk`, ejecuta con `eclipse-temurin:21-jre`, nunca `latest`. Mantén CI en 21, con un job en 17 solo mientras publiques bytecode 17.

## Pattern matching que se gana el sitio

Tipos sealed más record patterns dan exhaustividad. Un switch que el compilador comprueba gana al visitor con `default` que ignora un evento nuevo.

```java
sealed interface PaymentEvent permits Authorised, Captured, Failed, Refunded {}
record Authorised(String orderId, Money amount, CardScheme scheme) implements PaymentEvent {}
record Captured(String orderId, Money captured, String pspReference) implements PaymentEvent {}
record Failed(String orderId, DeclineReason reason, boolean retryable) implements PaymentEvent {}
record Refunded(String orderId, Money amount, RefundReason reason) implements PaymentEvent {}
record Money(long minorUnits, Currency currency) {}

static String describe(PaymentEvent event) {
    return switch (event) {
        case Authorised(String orderId, Money(long amount, var currency), CardScheme scheme) ->
                "Order %s authorised for %d %s via %s".formatted(orderId, amount, currency, scheme);
        case Captured(String orderId, Money money, var psp) ->
                "Order %s captured %s (%s)".formatted(orderId, money, psp);
        case Failed(String orderId, DeclineReason reason, boolean retryable) when retryable ->
                "Order %s soft-declined (%s), retry scheduled".formatted(orderId, reason);
        case Failed(String orderId, DeclineReason reason, boolean retryable) ->
                "Order %s hard-declined (%s), no retry".formatted(orderId, reason);
        case Refunded(String orderId, Money money, RefundReason reason) ->
                "Order %s refunded %s (%s)".formatted(orderId, money, reason);
    };
}
```

Un quinto evento y `describe` deja de compilar. Bien. El patrón anidado `Money(long amount, var currency)` hace trabajo real, y el guard `when` mantiene la política de reintento en una expresión. No usaría esto para un enum de dos casos; la ceremonia no compensa.

## Hilos virtuales, un endpoint cada vez

`Executors.newVirtualThreadPerTaskExecutor()` da un hilo virtual por tarea. La ganancia es concurrencia para I/O bloqueante, no throughput de CPU.

El pinning es la primera trampa. En 21, un hilo virtual bloqueado dentro de `synchronized` o de un frame nativo fija su carrier. Con suficientes carriers fijados, el scheduler se atasca. Ejecuta staging con `-Djdk.tracePinnedThreads=full` y vigila `jdk.VirtualThreadPinned` en JFR. Sustituye los bloques `synchronized` calientes por `ReentrantLock` donde controlas el código; no puedes arreglar un driver que sincroniza por dentro. ThreadLocal sigue funcionando, pero cachés para cientos de hilos de plataforma se vuelven fugas a escala. Los scoped values son la respuesta, pero en 21 son preview.

El trabajo CPU-bound se queda en `Executors.newFixedThreadPool(Runtime.getRuntime().availableProcessors())`. Para JDBC, el pool es el límite: 20 conexiones detrás de 10.000 hilos virtuales mueven la cola, no la eliminan. Feo, pero es la restricción.

## Prueba en 21, luego canario

Pasa la suite en 21 con el bytecode viejo: JVM nueva. Los fallos de dependencias, locale y flags salen ahí. Publica luego bytecode 21 con hilos de plataforma; los virtuales, por endpoint.

Canario con `-XX:StartFlightRecording=filename=app.jfr,settings=profile` y la línea `-Xlog:gc*`. Compara p99, asignación, CPU de GC e hilos con la base 17 durante un ciclo completo. Un canario con solo tráfico sano no demuestra nada.

El rollback no debería necesitar rebuild. Mantén desplegable la imagen anterior, o construye dos artefactos del mismo commit: `--release 17` y `--release 21`. Los jars multi-release añaden riesgo de empaquetado que no quiero a las 03:00.

| Cambio | Síntoma en ejecución | Acción |
|---|---|---|
| `Thread.stop/suspend/resume` lanzan `UnsupportedOperationException` | Un pool muere en un camino poco usado | Busca llamadas por reflexión; sustituye la librería |
| Security Manager desactivado por defecto | `System.setSecurityManager` lanza al arrancar | Usa controles del SO |
| CLDR por defecto | Cambian fechas, moneda y límites de semana | Corrige aserciones; luego valora `COMPAT` |
| Byte Buddy o ASM viejos | `Unsupported class file major version 65` en tests | Actualiza Mockito, Byte Buddy y ASM |
| Flags de GC eliminados | La JVM no arranca: opción desconocida | Reescribe los start scripts para `-Xlog` y flags de 21 |
| `synchronized` alrededor de I/O bloqueante | Carriers fijados y caída de throughput | Usa `ReentrantLock` o hilos de plataforma en ese camino |
| Hilos virtuales con un pool JDBC pequeño | Más latencia sin ganancia de throughput | Dimensiona el pool a la base de datos, no al número de hilos |
| Finalizers usados para limpieza | Fugas con `--finalization=disabled` | Usa `Cleaner` |

## Un plan por fases con vuelta atrás

```mermaid
flowchart TD
    A[Base: build y ejecución en 17] --> B[Suite completa en 21, bytecode aún 17]
    B -->|fallos| B1[Arreglar dependencias, locale, flags]
    B1 --> B
    B --> C[Publicar bytecode 21, hilos de plataforma]
    C --> D[Canario con JFR y logs de GC]
    D -->|regresión de p99 o asignación| R[Volver a la imagen 17 anterior]
    R --> A
    D -->|dentro de presupuesto| E[Activar hilos virtuales por endpoint]
    E -->|pinning o regresión de latencia| R
    E --> F[Revisar GC: G1 vs ZGC generacional]
    F --> G[Despliegue completo]
```

## Qué haría después

- Pasar `jdeps --jdk-internals`, `jdeprscan --release 21 --for-removal` y `jdeps --multi-release 21` al jar.
- Fijar el toolchain y `--release 21`.
- Actualizar Lombok, Byte Buddy, ASM, Netty, JNA y el driver JDBC primero.
- Corregir las aserciones de locale antes de culpar al runtime.
- Publicar bytecode 21 con hilos de plataforma; luego, hilos virtuales por endpoint.
- Hacer canario con JFR y logs de GC; imagen anterior lista.
- Dejar las preview fuera de producción.

Una migración es un build que fija sus entradas y un despliegue que puede ir hacia atrás.
