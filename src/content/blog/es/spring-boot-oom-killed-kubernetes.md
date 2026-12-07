---
title: "Por qué tu aplicación Spring Boot muere en Kubernetes"
description: "El código de salida 137 es el kernel, no la JVM. Una guía práctica sobre límites de cgroup v2, container awareness de la JVM, memoria fuera del heap y los flags que deciden si tu pod de Spring Boot sobrevive."
pubDate: 2026-12-09T09:00:00Z
lang: es
tags: ["Spring Boot", "Kubernetes", "JVM"]
draft: false
---

## El pod que reinicia sin stack trace

Un pod de Spring Boot reinicia de noche. El log se corta a mitad de una petición: sin excepción, sin shutdown hook, sin heap dump. `kubectl describe pod` dice `Reason: OOMKilled`, `Exit Code: 137`. Alguien sube el límite de memoria, el pod aguanta un tiempo y vuelve a pasar.

Rara vez es un bug de la JVM: son dos sistemas de out-of-memory distintos que se leen como uno. El kernel mató el contenedor porque su cgroup superó un límite; a la JVM nadie le preguntó. El código 137 es 128 más 9, `SIGKILL`, así que no se ejecutó código Java ni nada pudo registrar el motivo.

La pista es `OOMKilled`, no 137 por sí solo: una liveness probe que falla también termina en `SIGKILL`. Y no lo confundas con `java.lang.OutOfMemoryError`, la excepción de la propia JVM: trae stack trace, normalmente sale con código 1 y se puede capturar y volcar. Una es un fallo de asignación en Java; la otra es el OOM killer de Linux.

## Qué ve realmente la JVM dentro de un contenedor

Con `-XX:+UseContainerSupport` (true por defecto), HotSpot lee el límite del cgroup en lugar de la memoria del nodo. `-XX:MaxRAM` pasa a ser el mínimo entre la memoria física y la restricción del entorno, y el heap se deriva de ahí. En cgroup v2 el fichero es `memory.max`. JDK 15 añadió soporte de cgroup v2, JDK 17 es la base segura y Kubernetes lo tiene estable desde 1.25. JDK 21 lo detecta bien; una compilación antigua de JDK 8 puede ver la memoria del host sin avisar.

El valor por defecto que causa el problema es `-XX:MaxRAMPercentage`, un 25 por ciento. Un límite de 1 GiB da un heap máximo de 256 MiB: una JVM educada y una aplicación maleducada. Una app de Spring Boot con pool de conexiones, cachés e Hibernate no cabe cómoda: o se llena el heap y sale un `OutOfMemoryError`, o las regiones fuera del heap empujan el cgroup por encima del límite y el kernel mata el proceso. Subir el límite sin cambiar el porcentaje solo mueve la pared. `java -XshowSettings:system -version` muestra lo detectado en Linux y `-XX:+PrintFlagsFinal` los flags efectivos. Ejecuta ambos dentro del pod.

La CPU también sale de la cuota del cgroup: el número de procesadores dimensiona los hilos del GC y pools internos, y `-XX:ActiveProcessorCount` lo sobrescribe. Un límite de CPU es una cuota CFS, no una reserva de núcleos: cuando el cgroup la gasta, todos los hilos esperan al siguiente periodo, incluidos los del GC. El throttling estira las pausas del GC y el JIT, y un límite ajustado puede dejar sin CPU a una liveness probe y producir el 137 que investigas. Míralo antes de culpar al heap.

Peticiones y límites hacen trabajos distintos: la request es lo que reserva el planificador y protege al pod de la expulsión por presión de nodo; el limit es lo que aplica el kernel. La JVM dimensiona el heap desde el límite, no desde la request: 512 MiB de request con 4 GiB de límite se planifica como un pod pequeño y proyecta un heap grande. Un límite sin request se copia a la request; sin límite, la JVM ve la memoria del nodo y el OOM killer del nodo pasa a ser tu límite.

## El heap no es el proceso

`-Xmx` limita una sola región. El cgroup cuenta cada página que toca el proceso: metaspace, code cache, pilas de hilos, buffers directos, metadatos del GC, JNI y librerías nativas, interior de la JVM y los stack chunks de los hilos virtuales, que viven en el heap de Java. Un pod puede morir por OOMKilled con un heap lejísimos de su máximo.

El metaspace guarda metadatos de clases y no tiene tope por defecto. Spring genera proxies y subclases CGLIB, y cada clase dinámica consume metadatos; si lo limitas demasiado bajo, cambias un OOM kill por `OutOfMemoryError: Metaspace` en un despliegue. El code cache guarda código compilado por JIT, 240 MB máximo por defecto con compilación por niveles; cuando se llena, el compilador se detiene y el rendimiento se hunde. Las pilas de hilos de plataforma son 1 MB por defecto en Linux/x64 y 2 MB en Linux/AArch64, reservadas por adelantado y comprometidas según se usan. Los buffers directos de Netty, NIO y TLS viven fuera del heap bajo `-XX:MaxDirectMemorySize`. La tabla de card marking, los remembered sets y los bitmaps de G1 crecen con el heap. Las librerías JNI y el código de compresión reservan memoria nativa que ningún flag de la JVM controla.

| Región | Qué contiene | Control en JDK 21 | Default |
|---|---|---|---|
| Heap de Java | Objetos y stack chunks de hilos virtuales | `-XX:MaxRAMPercentage` o `-Xmx` | 25% de `MaxRAM` |
| Metaspace | Metadatos de clases, compressed class space | `-XX:MaxMetaspaceSize` | Sin límite |
| Code cache | Métodos compilados por JIT | `-XX:ReservedCodeCacheSize` | 240 MB con compilación por niveles |
| Pilas de hilos de plataforma | Una pila por hilo de plataforma | `-Xss` / `-XX:ThreadStackSize` | 1 MB Linux/x64, 2 MB Linux/AArch64 |
| Buffers directos | NIO, Netty, TLS | `-XX:MaxDirectMemorySize` | La JVM elige si no se define |
| Estructuras del GC | Card table, remembered sets, bitmaps | Tamaño del heap y colector | Según el colector |
| JNI y librerías nativas | malloc, OpenSSL, compresión, drivers | Según la librería | NMT no las rastrea |
| Interior de la JVM | Intérprete, compiladores, símbolos, buffers de JFR | Pocos flags | Casi fijo |

Native Memory Tracking cubre la parte que pertenece a la JVM: `-XX:NativeMemoryTracking=summary` y luego `jcmd <pid> VM.native_memory summary` (o `summary.diff` contra una línea base). Añade entre un 5 y un 10 por ciento de overhead y no rastrea código nativo de terceros ni librerías de clases del JDK. Explica metaspace, code cache, pilas, GC e interior de la JVM, pero no un allocator nativo ni una librería que hinchó el RSS. Úsalo para descartar regiones.

## Qué cambia JDK 21

JDK 21 soporta cgroup v2, usa G1 por defecto y sigue poniendo `MaxRAMPercentage` en 25.

Los hilos virtuales son la particularidad de JDK 21: sus pilas son stack chunks en el heap que crecen con la profundidad de llamadas, así que `-Xss` dimensiona hilos de plataforma, no estos. Es barato por tarea en espera, pero el coste se muda al heap: pilas profundas, cachés en `ThreadLocal` y millones de hilos aparcados compiten por `-Xmx`. En 21, bloquear dentro de `synchronized` o una función nativa fija el carrier; el JEP 491 de JDK 24 arregla la parte de monitores. JFR emite `jdk.VirtualThreadPinned` con umbral de 20 ms, la forma más barata de verlo. Y el JEP 444 avisa de que G1 no soporta stack chunks gigantes: una pila de hilo virtual que llega a la mitad del tamaño de región (que puede ser 512 KB) puede lanzar `StackOverflowError` con heap de sobra.

## Convertir un límite en un presupuesto

Empiezo Spring Boot con el heap entre el 60 y el 70 por ciento del límite, no al 90, y topes explícitos para lo que crece en silencio. `-XX:MaxRAMPercentage=65` sobre 2 GiB da 1,3 GiB de heap y deja unos 700 MiB. `-XX:InitialRAMPercentage=40` acorta la rampa de arranque. `-XX:MaxMetaspaceSize=192m` es generoso y finito. `-XX:ReservedCodeCacheSize=128m` cubre el JIT normal; mira `jcmd <pid> Compiler.codecache` antes de bajarlo. `-Xss512k` reduce a la mitad la reserva por hilo de plataforma, y no bajaría mucho más con Spring y un driver JDBC en la pila. `-XX:MaxDirectMemorySize=128m` hace que una fuga de buffers directos falle rápido. Los topes son vallas, no reservas: demasiado bajos provocan otra caída. Nunca configures `-Xmx` y `MaxRAMPercentage` a la vez; el porcentaje mantiene el límite de Kubernetes como única fuente de verdad.

## El Deployment, con la aritmética a la vista

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
spec:
  replicas: 3
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders
    spec:
      containers:
        - name: orders
          image: orders:1.0.0
          env:
            - name: JAVA_TOOL_OPTIONS
              value: >-
                -XX:InitialRAMPercentage=40
                -XX:MaxRAMPercentage=65
                -XX:MaxMetaspaceSize=192m
                -XX:ReservedCodeCacheSize=128m
                -Xss512k
                -XX:MaxDirectMemorySize=128m
                -XX:+HeapDumpOnOutOfMemoryError
                -XX:HeapDumpPath=/var/dumps
                -Xlog:gc*:stdout:time,uptime,level,tags
          resources:
            requests:
              cpu: 500m
              memory: 1Gi
            limits:
              cpu: "2"
              memory: 2Gi
          volumeMounts:
            - name: dumps
              mountPath: /var/dumps
      volumes:
        - name: dumps
          emptyDir:
            sizeLimit: 8Gi
```

Con 2 GiB, el 65 por ciento son unos 1,3 GiB de heap. Metaspace, code cache y buffers directos suman como máximo 448 MiB; las pilas a 512 KB en 200 hilos son 100 MB; GC e interior de la JVM ocupan el resto. Cabe con holgura.

La request de 1 GiB está a propósito por debajo del límite. Solo es honesta si el working set ronda 1 GiB; si no, el planificador empaqueta el nodo y el kubelet te expulsa. La JVM no lee la request: dimensiona desde el límite de 2 GiB. Esa asimetría es el punto. La request de CPU de 500m con 2 núcleos de límite deja cuota para ráfagas de GC y JIT; si te importa más el p99, sube la request y quita el límite de CPU.

## El manual de diagnóstico

Empieza por el pod, no por la JVM.

```bash
kubectl describe pod orders-7d9c8b6f4-x2vql
kubectl logs orders-7d9c8b6f4-x2vql --previous
```

`Last State` da el motivo y el código de salida; `Events` separa un OOM del cgroup de un kill por liveness o una expulsión. Después compara lo que ve el kernel con lo que cree la JVM:

```bash
cat /sys/fs/cgroup/memory.max
cat /sys/fs/cgroup/memory.current
cat /sys/fs/cgroup/memory.events
jcmd 1 VM.native_memory summary
jcmd 1 GC.heap_info
jcmd 1 VM.metaspace
jcmd 1 Thread.print
jcmd 1 Compiler.codecache
```

Con namespace de cgroup privado, `/sys/fs/cgroup` es el cgroup del contenedor; si no, lee `/proc/self/cgroup`. `memory.events` es el fichero que todos olvidan: `oom_kill` demuestra que el kernel mató algo aquí, y un `high` que sube indica throttling antes del kill. `jcmd` necesita el mismo usuario que la JVM; si la app es PID 1, `jcmd 1 ...` funciona, y `jcmd -l` puede no listarla dentro de un contenedor.

Cuando un snapshot no basta:

```bash
jcmd 1 JFR.start name=oom settings=profile duration=5m filename=/var/dumps/app.jfr
jcmd 1 GC.heap_dump /var/dumps/heap.hprof
```

Un heap dump es un fichero del tamaño aproximado del heap vivo y puede pausar la JVM. Nunca lo escribas en un `emptyDir` con backend de memoria, o el propio dump provocará el OOM kill que investigas. JFR es más barato y muestra asignaciones, pausas de GC y pinning, pero tampoco ve el allocator nativo.

Con Actuator, las métricas son la vista larga: `jvm.memory.used` y `jvm.memory.max` etiquetadas por `area` e `id`, `jvm.buffer.memory.used`, `jvm.gc.pause`, `jvm.threads.live`. Consulta `/actuator/metrics/jvm.memory.used?tag=area:nonheap`. Alerta sobre el working set del contenedor contra el límite, no solo sobre el heap: la línea del OOM kill pertenece al cgroup.

```mermaid
flowchart TD
    A[El pod reinicia] --> B{kubectl describe pod<br/>motivo del último estado}
    B -->|OOMKilled, salida 137| C[El kernel mató el contenedor<br/>memory.max del cgroup superado]
    B -->|Error, salida 1| D[java.lang.OutOfMemoryError en logs]
    C --> E{¿Heap cerca del máximo?}
    E -->|sí| F[Bajar MaxRAMPercentage<br/>o subir el límite de memoria]
    E -->|no| G[jcmd VM.native_memory summary]
    G --> H{¿Qué región crece?}
    H -->|Metaspace| I[Acotar MaxMetaspaceSize<br/>revisar class loaders]
    H -->|Hilos| J[Acotar Xss<br/>buscar fugas de hilos]
    H -->|Otra o nativa| K[Buffers directos, JNI, GC]
    C --> L{¿Throttling de CPU alto?}
    L -->|sí| M[Subir límite o request de CPU]
    D --> N[jcmd GC.heap_info<br/>heap dump si hace falta]
```

Trata el límite del contenedor como el contrato real: heap con holgura, topes explícitos para lo que crece en silencio y una request que refleje la realidad. Instrumenta el cgroup, no solo el heap: el misterio termina cuando ves qué región cruzó la línea.

## References

- [The java Command, Java SE 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
- [Virtual Threads, Java SE 21](https://docs.oracle.com/en/java/javase/21/core/virtual-threads.html)
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)
- [Native Memory Tracking, Java SE 21](https://docs.oracle.com/en/java/javase/21/vm/native-memory-tracking.html)
- [The jcmd Command, Java SE 21](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jcmd.html)
- [Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [About cgroup v2](https://kubernetes.io/docs/concepts/architecture/cgroups/)
- [Node-pressure Eviction](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/)
- [Control Group v2, Linux kernel documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [Spring Boot Actuator Metrics](https://docs.spring.io/spring-boot/reference/actuator/metrics.html)
