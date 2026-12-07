---
title: "Migrar aplicaciones empresariales de Java 17 a Java 25"
description: "Estrategia de migración entre dos LTS: qué cambió realmente entre 21 y 25, los cambios de integridad que rompen en ejecución y un plan para equipos que siguen en 17."
pubDate: 2026-12-08T09:00:00Z
lang: es
tags: ["Java", "Migration", "JVM"]
draft: false
---

## Dos saltos LTS, un plan

Java 25 es la segunda LTS después de 17, y la mayoría de los equipos no elige entre esas dos versiones, sino cuántos pasos intermedios dar. La etapa 17 a 21 ya la cubrí antes. Esta trata de 21 a 25 y de un parque que sigue en 17 en producción.

El delta importa menos por el lenguaje que por la frontera de integridad de la JVM: de la reflexión al acceso nativo y a `sun.misc.Unsafe`. Eso es lo que falla en producción.

## Qué se volvió permanente

Entre 22 y 25 la plataforma finalizó variables y patrones sin nombre (JEP 456, 22), la API FFM (JEP 454, 22), los comentarios de documentación en Markdown (JEP 467, 23), la Class-File API (JEP 484, 24), los stream gatherers (JEP 485, 24), los scoped values (JEP 506, 25), las importaciones de módulos (JEP 511, 25), los ficheros fuente compactos (JEP 512, 25) y los cuerpos de constructor flexibles (JEP 513, 25). Los record patterns, el pattern matching para switch, los hilos virtuales y las colecciones secuenciadas ya eran definitivos en 21.

Scoped values es el que adoptaría: sustituye las cachés de `ThreadLocal` que se comportan mal con hilos virtuales. La concurrencia estructurada no: JEP 505 es su quinta preview, así que mantén `StructuredTaskScope` fuera de producción salvo que aceptes class files de preview. Primitive types in patterns (JEP 507) sigue en preview, igual que stable values (JEP 502); la Vector API (JEP 508) sigue incubando.

Las plantillas de string fueron al contrario: preview en 21 y 22, retiradas antes de 23. Un `STR."..."` en una rama no compilará en 25.

## Los cambios de integridad son la migración

La ventana 21-25 es donde el JDK terminó de cerrar puertas que empezó a cerrar en 9 y 17. El Security Manager es el caso contundente: JEP 486 lo deshabilitó permanentemente en 24. No se puede activar al arrancar ni instalar en ejecución, y `-Djava.security.manager=allow` ahora es un error. La API sigue ahí, pero no hace nada; si un script de arranque aún lo activa, la JVM no arranca. Usa controles del contenedor y del SO.

`sun.misc.Unsafe` es la despedida larga. JEP 471 deprecó sus métodos de acceso a memoria en 23, y JEP 498 empezó a avisar en el primer uso en 24. En 25 el defecto sigue siendo `warn`; el plan es `deny` en 26 o después. No esperes a la excepción. Pasa la suite con `--sun-misc-unsafe-memory-access=deny`: el llamador suele ser un serializador, una caché o un transporte de red. Actualízalo; `VarHandle` y la API FFM son los reemplazos.

JNI es la tercera puerta. JEP 472 convirtió la carga y el enlazado de librerías nativas en una operación restringida en 24. El defecto es un aviso por módulo, fácil de perder en el arranque. Si usas transportes nativos, un cliente JDBC nativo o un agente, concede acceso con `--enable-native-access=ALL-UNNAMED` (mejor, por módulo) y prueba con `--illegal-native-access=deny`.

Sigue la política de integridad por defecto que hizo fuerte el encapsulamiento en 17 (JEP 403). La reflexión fue el primer acto; el acceso nativo y Unsafe son el segundo.

| Cambio | Síntoma | Acción |
|---|---|---|
| Security Manager deshabilitado (24) | Error al arrancar; `setSecurityManager` lanza | Elimina flag y suposiciones de política |
| Acceso a memoria de Unsafe (23, 24) | Un aviso que nombra al primer llamador | Actualiza la librería; prueba con `=deny` |
| Restricciones de JNI (24) | Un aviso por módulo | `--enable-native-access`; prueba con `=deny` |
| `Thread.suspend` y `resume` eliminados (23) | `NoSuchMethodError` desde un jar viejo | Actualiza la dependencia; escanea con JDK 21 |
| Datos de locale COMPAT eliminados (23) | `java.locale.providers=COMPAT` se ignora | Corrige aserciones y plantillas |
| Procesamiento de anotaciones desactivado (23) | Getters de Lombok: `cannot find symbol` | Declara procesadores; pon `-proc:full` |
| Class file versión 69 | `Unsupported class file major version 69` | Actualiza Lombok, ASM, Byte Buddy y agentes |

## APIs eliminadas y cambios silenciosos

La lista de APIs eliminadas entre 22 y 25 es corta: `Thread.countStackFrames` en 22, `Thread.suspend` y `resume` más varios métodos de `ThreadGroup` en 23, dos campos en 24, dos métodos de Swing en 25. El peligro son los jars viejos. `Thread.suspend` se eliminó, no se degradó: una dependencia antigua recibe `NoSuchMethodError`, un `Error` que suele saltarse el catch previsto. También ejecuto `jdeprscan` desde 21: 25 puede que ya no resuelva un método que eliminó.

Los silenciosos importan más. Desde 23, `javac` no procesa anotaciones salvo que se lo pidas: sin `-processor`, sin processor path, sin `-proc:only` o `-proc:full`, no hay procesamiento. Un proyecto con Lombok que compilaba en 21 falla en 25 con `cannot find symbol` en cada getter generado. Declara los procesadores y pon `-proc:full`; Maven lo expone como `maven.compiler.proc`.

Los datos de locale COMPAT desaparecieron en 23. El artículo anterior sugería `-Djava.locale.providers=COMPAT` como muleta; en 25 se ignora. Corrige las aserciones o implementa un proveedor de locale. Es el tipo de cambio que no rompe el build: cambia una factura.

## Los hilos virtuales por fin aburren

Los hilos virtuales eran definitivos en 21, pero se fijaban con `synchronized`. JEP 491 lo arregló en 24: un hilo virtual puede bloquearse en un monitor sin retener su carrier. `-Djdk.tracePinnedThreads`, que recomendé la última vez, se eliminó; usa JFR y el evento `jdk.VirtualThreadPinned`, que ahora registra el motivo y el carrier.

Sigue habiendo pinning cuando código nativo vuelve a Java y se bloquea, y durante la carga de clases. El pool de conexiones es el límite: los hilos virtuales mueven la cola, no crean conexiones.

Que scoped values sea definitivo en 25 es la otra mitad. `ScopedValue` da contexto por petición sin copia por hilo ni fuga al reutilizarlo. La concurrencia estructurada sigue en preview: usa scoped values ahora y espera al scope.

## GC, huella y arranque

La recolección de basura cambió más de lo que sugieren las notas. ZGC generacional es el defecto desde 23 (JEP 474) y el modo no generacional se eliminó en 24 (JEP 490), así que `-XX:-ZGenerational` ya no es válido. G1 sigue siendo el defecto, con region pinning desde 22 y late barrier expansion desde 24. Shenandoah generacional pasó a producto en 25 (JEP 521).

Dos funciones de 25 merecen medirse. Las cabeceras de objeto compactas (JEP 519) ya son producto y se activan con `-XX:+UseCompactObjectHeaders`; reducen presión de heap, pero son opt-in. El trabajo AOT (JEP 483 en 24, JEP 514 y 515 en 25) ataca el arranque, que importa más en contenedores que en una VM larga. Un canario con tráfico real es el único benchmark en el que confío.

Los contenedores apenas cambian aquí. `-XX:+UseContainerSupport` lleva años activo por defecto y la JVM entiende cgroup v2 desde 15. Compruebo que la imagen no lo haya desactivado, que la base sea una JRE 25 fijada y no `latest`, y lo que ve la JVM: `-XshowSettings:system` y `-Xlog:os+container:trace` baten a adivinar. Luego fijo `-XX:MaxRAMPercentage` a conciencia, porque el heap no es todo el proceso.

## El plan para un parque en 17

Para un equipo que sigue en 17, no saltaría a 25 en producción, ni insistiría en parar en 21. Separa el JDK de build, el JDK de ejecución y el bytecode objetivo; cada uno puede moverse por separado.

El paso uno es el inventario, con las herramientas de 25 sobre los artefactos de 17:

```bash
jdeps --jdk-internals --multi-release 25 -cp 'lib/*' app.jar
jdeprscan --release 25 --for-removal --class-path 'lib/*' app.jar
```

Hazlo también con cada jar de dependencia. El paso dos es un build en 25 que aún publique 17. Parece raro, pero detecta cambios de compilador y de procesamiento de anotaciones antes de cambiar lo que despliegas:

```xml
<properties>
  <maven.compiler.release>17</maven.compiler.release>
  <maven.compiler.proc>full</maven.compiler.proc>
</properties>
```

Mantén el job de tests en 17 y luego pasa la suite a 25 con el bytecode viejo: allí aparecen los fallos de dependencias, locale y flags. El paso tres es el canario de runtime: bytecode 17 en una JVM 25, una instancia, un ciclo completo de tráfico, con JFR y logs de GC. Si p99 o la asignación empeoran, vuelve a la imagen anterior, no al commit. El paso cuatro es bytecode 25 con hilos de plataforma; el cinco, hilos virtuales y scoped values por endpoint, y después la revisión de GC.

CI debería ser una matriz: 17 mientras publiques bytecode 17, 21 si mantienes una base, y 25 como objetivo. Fija el toolchain y `--release`; «todos tienen 25 instalado» no es una garantía de build.

Por último, las dependencias. Lombok añadió soporte de JDK 25 en 1.18.40. ASM 9.8 añadió la constante de class file de Java 25. Byte Buddy 1.17.5 es la primera versión que lee class file 69, así que actualiza Mockito en vez de fijar Byte Buddy a mano. Cobertura, plugins de bytecode y agentes también leen class files; si uno es viejo, falla en un test con `Unsupported class file major version 69`, no en producción. Buen modo de fallo, si ejecutas los tests.

```mermaid
flowchart TD
    A[Base en producción: 17] --> B[Inventario con herramientas de JDK 25]
    B --> C[Build en 25, release 17]
    C --> D[Suite completa en 25, bytecode 17]
    D -->|fallos| E[Corregir dependencias, flags, locale]
    E --> D
    D -->|verde| F[Canario de runtime 25, bytecode 17]
    F -->|regresión| A
    F -->|dentro de presupuesto| G[Publicar bytecode 25]
    G --> H[Hilos virtuales y scoped values por endpoint]
    H --> I[Revisión de GC y heap]
    I --> J[Despliegue completo]
```

Una migración no es un número de versión; es un conjunto de contratos que vuelves a verificar. La parada en 21 es opcional, el objetivo 25 no, y los cambios de integridad van primero.

## References

- [OpenJDK: JEPs in JDK 25 integrated since JDK 21](https://openjdk.org/projects/jdk/25/jeps-since-jdk-21)
- [JEP 486: Permanently Disable the Security Manager](https://openjdk.org/jeps/486)
- [JEP 498: Warn upon Use of Memory-Access Methods in sun.misc.Unsafe](https://openjdk.org/jeps/498)
- [JEP 472: Prepare to Restrict the Use of JNI](https://openjdk.org/jeps/472)
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [JEP 519: Compact Object Headers](https://openjdk.org/jeps/519)
- [Oracle JDK 25 Migration Guide: Removed APIs](https://docs.oracle.com/en/java/javase/25/migrate/removed-apis.html)
- [Java Language Changes, Java SE 25](https://docs.oracle.com/en/java/javase/25/language/java-language-changes-summary.html)
- [JDK 23 Release Notes: annotation processing disabled by default](https://www.oracle.com/java/technologies/javase/23-relnote-issues.html)
- [ASM versions](https://asm.ow2.io/versions.html)
- [Lombok changelog](https://projectlombok.org/changelog)
