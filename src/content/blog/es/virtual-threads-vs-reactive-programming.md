---
title: "¿Los virtual threads están matando la programación reactiva?"
description: "Una comparación práctica entre hilos virtuales y código reactivo en Java: hilos portadores, pilas en el heap, pinning tras JDK 24, contrapresión, observabilidad y cuándo sigue ganando cada modelo."
pubDate: 2026-12-07T00:30:00Z
lang: es
tags: ["Java", "Virtual Threads", "Software Architecture"]
draft: false
---

## La respuesta corta

No. Pero los hilos virtuales le quitaron a la programación reactiva la razón principal por la que la mayoría de los equipos la elegían.

He escrito los dos estilos: servlets bloqueantes con pool de hilos y cadenas de Reactor. Ambos pueden ser correctos. La diferencia que importa es qué te hace barato cada modelo.

Cuando los hilos virtuales se finalizaron en JDK 21 (JEP 444), el modelo de un hilo por petición recuperó su escalabilidad sin obligarte a vivir en callbacks. Eso no borra WebFlux. Redibuja el default. La programación reactiva pasa a ser una herramienta especializada para streaming, contrapresión y fan-out muy grande, no la única forma de sobrevivir a la E/S.

## Qué es un hilo virtual y qué no es

Un hilo virtual sigue siendo un `Thread`. La JDK lo planifica sobre unos pocos hilos de plataforma llamados portadores (carriers). Cuando se bloquea en una operación de E/S, se desmonta, el portador queda libre y otro hilo virtual corre sobre él. El diagrama es toda la idea:

```mermaid
flowchart LR
    subgraph VT["Hilos virtuales: una tarea por petición"]
        r1[Petición A] --> v1[Hilo virtual A]
        r2[Petición B] --> v2[Hilo virtual B]
        r3[Petición C] --> v3[Hilo virtual C]
        v1 --> c1[Portador 1]
        v2 --> c1
        v3 --> c2[Portador 2]
    end
    subgraph EL["Bucle de eventos: callbacks por petición"]
        r4[Petición A] --> loop[Hilo del bucle de eventos]
        r5[Petición B] --> loop
        r6[Petición C] --> loop
        loop --> q[Callbacks en cola / cadena reactiva]
    end
```

La frase que se suele saltar: los hilos virtuales no son hilos más rápidos. No ejecutan código más rápido que los de plataforma; dan escala (throughput), no velocidad (latencia). Si tu carga es intensiva en CPU, o tu cuello de botella es un único lock caliente, no te aportan nada. Tampoco eliminan la necesidad de acotar el trabajo: eliminan al hilo como la cosa que acotas.

## La memoria cambia el modelo mental

Un hilo de plataforma envuelve un hilo del sistema operativo y su pila. La pagas tanto si el hilo trabaja como si está aparcado. La pila de un hilo virtual vive en el heap de Java como fragmentos (stack chunks) que crecen y se encogen mientras corre. Eso es lo que hace posibles a millones dentro de una sola JVM.

Posible no es gratis. Cada hilo virtual aparcado conserva su continuación, sus thread locals y los objetos que capturó su petición. El presupuesto ahora es el heap, no los slots de hilos nativos.

Por eso agrupar hilos virtuales en un pool es un anti-patrón: un pool reutiliza un recurso caro, y los hilos virtuales son baratos y tienen alcance de tarea. `Executors.newVirtualThreadPerTaskExecutor()` crea uno por tarea en vez de encolar tareas detrás de un conjunto fijo de workers. Si necesitas limitar concurrencia contra un servicio externo, usa un `Semaphore`, o deja que lo haga el pool de conexiones. Un pool JDBC de diez conexiones ya bloquea a la undécima; un semáforo encima solo crea una segunda cola.

`ThreadLocal` merece el mismo escepticismo. Cachear un `SimpleDateFormat` por hilo tenía sentido cuando los hilos se reutilizaban. Con uno virtual por tarea, lo instancias por tarea y multiplicas memoria. Prefiere formateadores inmutables, o scoped values, definitivos en JDK 25 (JEP 506).

## El consejo sobre pinning tiene fecha de vencimiento

Durante un tiempo, la advertencia era que un hilo virtual bloqueado dentro de `synchronized` quedaba anclado (pinned) a su portador. Era cierto en JDK 21. JEP 491, en JDK 24, rediseñó los monitores para que un hilo virtual pueda desmontarse dentro de bloques y métodos `synchronized`. La documentación de JDK 25 solo lista métodos nativos y funciones externas como causas de pinning.

Cuando un post de 2023 te diga que reemplaces cada `synchronized` por `ReentrantLock`, revisa la JDK. En 21 es buen consejo para secciones bloqueantes y calientes. En 24+ es casi innecesario; consérvalo para código que se bloquea en frames nativos.

Mide en vez de adivinar. JFR emite `jdk.VirtualThreadPinned` (habilitado por defecto) cuando un hilo anclado se bloquea más de 20 ms. `jcmd <pid> Thread.dump_to_file -format=json <file>` genera un thread dump que incluye hilos virtuales. `jdk.VirtualThreadStart` y `jdk.VirtualThreadEnd` están deshabilitados por defecto; actívalos en JFR cuando necesites el ciclo de vida completo.

## Dónde sigue ganando lo reactivo

Contrapresión (backpressure). Es el argumento que me importa, y los hilos virtuales no lo responden. Un hilo virtual que escribe a un consumidor lento se bloquea. Con un millón, tienes un millón de productores bloqueados y un buffer creciendo. Reactive Streams hace explícita la demanda: el consumidor pide n ítems y el productor los respeta. Para streaming, server-sent events, transferencias grandes o cualquier pipeline que no deba adelantarse a un sumidero lento, es una ventaja real. Spring WebFlux está construido sobre eso.

Fan-out muy grande con trabajo mínimo por ítem es el segundo caso. Si una petición dispara cientos de llamadas externas con payloads pequeños, un bucle de eventos las multiplexa en un puñado de hilos sin asignar cientos de pilas. Los hilos virtuales también abaratan esos hilos, pero no son gratis; el heap y el planificador siguen trabajando.

Tercero: ya tienes un código base de Reactor con operadores, métricas y tests alrededor. Reescribirlo como código bloqueante porque existen los hilos virtuales es un proyecto, no un refactor.

## Dónde simplifican los hilos virtuales

Un hilo por petición con dependencias bloqueantes. Spring MVC, JDBC, una pila servlet, un cliente HTTP síncrono: todo funciona tal como está escrito. En Spring Boot 3.2 o superior, `spring.threads.virtual.enabled=true` hace que el framework use hilos virtuales donde antes había pools de plataforma. Sin `Mono`, sin `flatMap`, sin handoff de contexto que depurar. La documentación de Spring recomienda Java 24 o superior, lo que coincide con el arreglo del pinning.

El código se lee de arriba abajo. Un stack trace apunta a la línea que se bloqueó. Un debugger funciona. Eso vale mucho en un equipo que no domina los operadores reactivos.

Una advertencia: no mezcles los modelos. Bloquear dentro de un bucle de eventos sigue siendo un bug. Y tu concurrencia real es el pool más pequeño del camino. Los hilos virtuales permiten 10.000 peticiones en vuelo; la base de datos permite 20 consultas. La cola se mueve; no desaparece.

## Un ejemplo pequeño

```java
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public class ThreadingDemo {

    private static final int TASKS = 200;
    private static final int POOL_SIZE = 20;
    private static final long IO_MILLIS = 200;

    public static void main(String[] args) throws Exception {
        run("pool fijo", Executors.newFixedThreadPool(POOL_SIZE));
        run("hilos virtuales", Executors.newVirtualThreadPerTaskExecutor());
    }

    private static void run(String label, ExecutorService executor) throws Exception {
        long start = System.nanoTime();
        try (executor) {
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < TASKS; i++) {
                futures.add(executor.submit(ThreadingDemo::simulateIo));
            }
            for (Future<?> future : futures) {
                future.get();
            }
        }
        long elapsedMillis = (System.nanoTime() - start) / 1_000_000;
        System.out.printf("%s: %d ms%n", label, elapsedMillis);
    }

    private static void simulateIo() {
        try {
            Thread.sleep(IO_MILLIS); // simula una llamada JDBC o HTTP bloqueante
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

Qué demuestra: con 200 tareas y un pool de 20, el pool fijo las ejecuta en diez tandas, porque cada tarea retiene su hilo mientras duerme. El ejecutor de hilos virtuales arranca las 200 y aparca a cada una, así que el tiempo de reloj lo fija la tarea más lenta y no las tareas divididas entre el tamaño del pool. Los números impresos solo ilustran la planificación. `sleep` no hace trabajo, así que esto no es un benchmark de throughput. Cambia el sleep por una llamada JDBC y la diferencia dependerá de cuánto se bloquea cada tarea frente a la concurrencia que permite la base de datos.

Lo que el ejemplo no muestra es memoria. Doscientos hilos no son nada; con un millón de hilos virtuales aparcados, el heap pasa a ser el número interesante.

## Concurrencia estructurada, en breve

Coordinar subtareas a mano sigue siendo incómodo; la cancelación y la propagación de errores se equivocan fácil. La concurrencia estructurada trata una familia de subtareas como una unidad. `StructuredTaskScope` sigue en preview en JDK 25 (JEP 505, quinta preview), así que requiere `--enable-preview` y todavía no tiene lugar en producción. Los scoped values, su compañero natural para propagar contexto, son definitivos en JDK 25 (JEP 506). En JDK 21, míralo; no construyas sobre ello.

## Matriz de decisión

| Carga de trabajo | Elección por defecto | Por qué |
| --- | --- | --- |
| CRUD petición/respuesta sobre JDBC | Hilos virtuales | El código bloqueante sigue siendo legible; el pool de conexiones acota la concurrencia |
| Agregar unas pocas llamadas HTTP por petición | Hilos virtuales | Código secuencial, timeouts simples, stack traces legibles |
| Streaming de respuestas grandes o SSE | Reactivo | La contrapresión es parte del contrato, no un añadido |
| Pipeline con consumidor lento | Reactivo | La demanda explícita evita buffering sin límite |
| Fan-out a cientos de servicios por petición | Cualquiera, y mide | Los hilos virtuales son más simples; el bucle de eventos usa menos heap por llamada en vuelo |
| Trabajo intensivo en CPU | Ninguno | Dimensiona el pool de CPU; los hilos virtuales no aportan |
| Código base Reactor existente | Reactivo | Una reescritura necesita una razón mayor que la moda |
| App servlet nueva en JDK 21+ | Hilos virtuales | Una propiedad, sin cambio de paradigma |

## Mi posición

Los hilos virtuales no mataron la programación reactiva. Terminaron con su monopolio sobre la E/S escalable en Java. Eso es sano. Lo reactivo sigue siendo la herramienta correcta cuando el flujo de datos mismo necesita ser controlado: streams, contrapresión, pipelines que no deben ahogar a un consumidor lento. Para el servicio típico de un hilo por petición que habla con una base de datos y un par de APIs, los hilos virtuales te dan casi toda la escalabilidad sin el impuesto cognitivo.

Empezaría servicios bloqueantes nuevos con hilos virtuales, mantendría WebFlux donde streaming o contrapresión son el requisito central, y no reescribiría uno en el otro sin una medición y una razón.

## Referencias

- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491)
- [JEP 505: Structured Concurrency (Fifth Preview)](https://openjdk.org/jeps/505)
- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [Java 25: Virtual Threads](https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html)
- [Java 25: Structured Concurrency](https://docs.oracle.com/en/java/javase/25/core/structured-concurrency.html)
- [Java 21 API: `Thread`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Thread.html)
- [Spring Boot: SpringApplication (hilos virtuales)](https://docs.spring.io/spring-boot/reference/features/spring-application.html)
- [Spring Framework: WebFlux](https://docs.spring.io/spring-framework/reference/web/webflux.html)
- [Spring blog: Spring Boot 3.2, Java 21 e hilos virtuales](https://spring.io/blog/2023/09/09/all-together-now-spring-boot-3-2-graalvm-native-images-java-21-and-virtual)
