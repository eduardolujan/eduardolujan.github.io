---
title: "Spring Boot 4: lo que los arquitectos de software necesitan saber"
description: "Una lectura arquitectónica de Spring Boot 4 y Spring Framework 7: baselines, modularización, contratos de nulabilidad, versionado de API, observabilidad, imagen nativa y una secuencia de migración segura."
pubDate: 2026-12-10T09:00:00Z
lang: es
tags: ["Spring Boot", "Java", "Software Architecture"]
draft: false
---

He hecho suficientes migraciones de Spring Boot para tener un reflejo: subir el parent, arreglar imports, pasar los tests. Spring Boot 4 no es esa clase de actualización. Cambia la forma de la plataforma, no solo sus versiones, y la mayoría de las decisiones interesantes son arquitectónicas. La línea 4.0 salió en noviembre de 2025 sobre Spring Framework 7.0; hoy la línea 4.x va por 4.2, así que distinguiré lo que llegó con 4.0 de lo afinado después.

## Los baselines son una decisión, no un detalle

El titular se malinterpreta con facilidad. Spring Boot 4 da soporte a Java 25 como último LTS, pero el baseline sigue siendo Java 17. Puedes adoptar Boot 4 sin mover tu runtime. Jakarta EE 11 es una restricción más dura: Servlet 6.1 implica Tomcat 11 o Jetty 12.1, JPA 3.2 llega con Hibernate 7.x y Bean Validation 3.1 con Hibernate Validator 9. Si tu plataforma fija un servidor antiguo, esa fijación bloquea la migración, no la versión de Spring. Quien use imagen nativa de GraalVM necesita 25 o superior.

En la práctica los separaría: Java 17 no es un problema si ya estás en 17 o 21; Jakarta EE 11 es coordinación de plataforma; GraalVM 25 es toolchain de build.

## La modularización cambia el contrato del classpath

El cambio con más consecuencias es que `spring-boot-autoconfigure` ya no es un monolito. Spring Boot 4 reparte su autoconfiguración en módulos enfocados, uno por tecnología, con starters y starters de test equivalentes. En 3.5 ese jar había crecido hasta unos 2 MiB; en 4.0 son módulos `spring-boot-<tecnología>` con paquetes raíz bajo `org.springframework.boot.<tecnología>`.

El classpath pasa a ser una declaración explícita de intención. En Boot 3, añadir Flyway al classpath bastaba para tener su autoconfiguración. En Boot 4, si el módulo de Flyway no está, no ocurre nada y nada se queja. Ese fallo silencioso debería estar en todos los runbooks de migración.

También cambia cómo pensamos las librerías compartidas. El equipo de Spring desaconseja soportar Boot 3 y 4 en el mismo starter, y estoy de acuerdo: se movieron paquetes y fronteras de módulo. Si mantienes un starter interno, probablemente necesites una línea 3.x y otra 4.x; decídelo antes de que migre la primera aplicación.

## La nulabilidad pasa a formar parte del contrato

Es fácil descartar JSpecify como mantenimiento de anotaciones. Creo que es un error. El código de Spring está anotado con JSpecify y la nulabilidad del framework se expresa a nivel de uso del tipo: `@Nullable` sobre el tipo, `@NullMarked` a nivel de paquete y precisión para genéricos, arrays y varargs. El propio Spring comprueba la consistencia con NullAway en su build.

```java
private @Nullable String fileEncoding;

public @Nullable String buildMessage(@Nullable String message,
                                     @Nullable Throwable cause) {
    // ...
}
```

La nulabilidad aparece ahora en el IDE, en la compilación de Kotlin y en el análisis estático. Un tipo de retorno `@Nullable` te dice que gestiones la ausencia, y Kotlin lo tratará como nullable. La migración puede destapar errores de compilación que son desajustes reales de contrato, no ruido. Mi recomendación es activar un comprobador de nulabilidad en tu código antes de migrar, para separar «Spring cambió un contrato» de «mi código ya estaba mal». JSpecify no se hereda al sobrescribir un método; copia el contrato a propósito.

## La evolución de la API entra en el framework

Dos capacidades importan más de lo que parecen. La primera es el versionado de API de primera clase en Spring MVC y WebFlux. Puedes declarar una versión en `@RequestMapping` y sus especializaciones, configurar cómo se resuelven las versiones (ruta, cabecera, query, tipo de medio), definir una base como `1.2+` para endpoints que no cambiaron y adjuntar avisos de deprecación. En el cliente, `RestClient`, `WebClient` y las interfaces HTTP pueden incluir la versión, y los clientes de test lo entienden.

La segunda es el registro de clientes HTTP. Las interfaces `@HttpExchange` existen desde Spring Framework 6, pero cablear cada proxy era repetitivo. Spring Framework 7 añade registro agrupado mediante `@ImportHttpServices`, un registro de proxies y configuración de cliente por grupo. Spring Boot 4 lo autoconfigura, con propiedades como `spring.http.serviceclient.<grupo>.base-url`.

Juntas mueven la evolución de la API de convención de wiki a preocupación del framework. Con varios servicios, estandarizaría el versionado ya, antes de que cada equipo invente su cabecera.

Sobre HTTP: `RestTemplate` va de salida. Se deprecó en la documentación en 7.0, se marcará formalmente como `@Deprecated` en 7.1 y está previsto retirarlo en 8.0. `RestClient` es el reemplazo para la pila imperativa. En 2026 no empezaría un servicio nuevo con `RestTemplate`.

El soporte de RFC 9457 no es nuevo en 4.0; `ProblemDetail`, `ErrorResponse` y `ResponseEntityExceptionHandler` existen desde Framework 6. Lo que cambió son los bordes: Boot tiene `spring.mvc.problemdetails.enabled` para el manejo de excepciones integradas y, en la línea 7.1/4.2, Spring MVC puede renderizar opcionalmente excepciones no gestionadas como problem details y ya no asigna automáticamente el campo `instance` a la ruta de la petición.

## Observabilidad: OTLP, no un número de versión

He visto «Micrometer 2» en notas de migración; seamos precisos: Spring Boot 4.0 trae Micrometer 1.16 y Micrometer Tracing 1.6, y la línea 4.2 trae Micrometer 1.18 y Tracing 1.8. No estás migrando a Micrometer 2; no construyas un plan alrededor de eso.

El cambio real es el starter de OpenTelemetry. Spring Boot 4 añade `spring-boot-starter-opentelemetry`, que trae las dependencias para exportar métricas y trazas por OTLP y autoconfigura el SDK de OpenTelemetry. El consejo arquitectónico es aburrido y correcto: sigue instrumentando con Micrometer Observation y trata el backend como un endpoint OTLP, no como un SDK de proveedor. La infraestructura soporta logs por OTLP, aunque Boot no instala un appender de Logback o Log4j2.

## GraalVM y eliminaciones

El soporte de imagen nativa es real, pero condicional. Spring Framework 7 pasó al formato unificado de «metadata de alcanzabilidad exacta» de GraalVM y subió el baseline de native-image a 25. Los hints de recursos usan ahora patrones glob, y registrar un hint de tipo implica introspección de sus miembros. Si mantienes `RuntimeHints` propios, reconstruye pronto y revísalos; es el tipo de cambio que pasa en CI sobre la JVM y falla al construir la imagen nativa.

Entre las eliminaciones que dolerán: Undertow (no es compatible con Servlet 6.1, así que se retira el soporte), las anotaciones `javax.annotation` y `javax.inject`, las antiguas opciones de path matching, OkHttp 3 y `ListenableFuture`. `spring-jcl` desaparece en favor de Apache Commons Logging 1.3.0. Jackson 2 sigue funcionando pero está deprecado en favor de Jackson 3, que se muda a los paquetes `tools.jackson`. `HttpHeaders` ya no implementa `MultiValueMap`, una ruptura real de código fuente.

## Secuencia de migración

Mi secuencia:

```mermaid
flowchart TD
    A[Spring Boot 3.x] --> B[Última 3.5.x, eliminar deprecaciones]
    B --> C{¿Java 17+ y contenedor Servlet 6.1?}
    C -->|No| D[Arreglar primero los baselines]
    C -->|Sí| E[Boot 4.0 con starters classic]
    E --> F[Arreglar imports, propiedades, tests]
    F --> G[Cambiar a starters modulares]
    G --> H[Limpieza de Jackson 3 y JSpecify]
    H --> I[Boot 4.1 o 4.2]
```

Primero llega a la última 3.5.x y limpia las deprecaciones; Spring lo recomienda y el diff se reduce. Después añade `spring-boot-starter-classic` y `spring-boot-starter-test-classic` para recuperar un classpath parecido al de Boot 3, arregla imports y propiedades, y solo entonces pasa a starters modulares. El migrador de propiedades ayuda con la configuración renombrada, pero es diagnóstico: retíralo después.

Dos riesgos de secuencia necesitan un responsable. Jackson 3 es uno: cambian los serializadores propios, las suposiciones sobre `ObjectMapper` y el registro de módulos, y el módulo de compatibilidad con Jackson 2 es un puente, no un destino. El otro es tu suite de test: la autoconfiguración de test también es modular, y `@SpringBootTest` ya no trae soporte de MockMvc de forma implícita.

## Qué cambió, por qué importa, qué hacer

| Qué cambió | Por qué importa | Acción |
| --- | --- | --- |
| La autoconfiguración se dividió en módulos | El classpath es un contrato explícito; los módulos ausentes fallan en silencio | Usa starters por tecnología; los classic solo como puente |
| Nulabilidad con JSpecify | La nulabilidad ya forma parte del contrato de la API | Activa un comprobador; corrige las rupturas de Kotlin |
| Jakarta EE 11 / Servlet 6.1 | Se movió el baseline del contenedor | Verifica Tomcat 11 o Jetty 12.1; descarta Undertow |
| Jackson 3 | Migración de paquetes y configuración | Porta los serializadores; Jackson 2 solo temporalmente |
| Versionado de API y clientes HTTP | La evolución de la API pasa al framework | Elige una estrategia de versión y un modelo de cliente |
| Starter de OpenTelemetry y OTLP | La ruta de exportación se estandariza | Instrumenta con Micrometer Observation; no persigas Micrometer 2 |
| GraalVM 25 y nueva metadata | Cambian el toolchain nativo y los hints | Reconstruye las imágenes pronto; revisa los hints propios |

## Qué haría yo

Si estás en 3.5, empieza ya con un único servicio de bajo riesgo. No porque la migración sea difícil, sino porque los fallos son silenciosos: un módulo ausente, un contrato de nulabilidad cambiado, un mapper de Jackson que ya no se registra. Un servicio te da la lista real de trabajo; después decides si el equipo de plataforma mantiene un starter 4.x compartido o si cada equipo repite los arreglos. También separaría la migración de Boot de un salto a Java 25; el baseline es 17 y un cambio a la vez mantiene el diff legible.

## References

- Spring Boot 4.0.0 available now: https://spring.io/blog/2025/11/20/spring-boot-4-0-0-available-now/
- Spring Framework 7.0 General Availability: https://spring.io/blog/2025/11/13/spring-framework-7-0-general-availability/
- Spring Boot 4.0 Migration Guide: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide
- Spring Boot 4.0 Release Notes: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Release-Notes
- Spring Framework 7.0 Release Notes: https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-7.0-Release-Notes
- Modularizing Spring Boot: https://spring.io/blog/2025/10/28/modularizing-spring-boot/
- Null-safe applications with Spring Boot 4: https://spring.io/blog/2025/11/12/null-safe-applications-with-spring-boot-4/
- Null-safety reference: https://docs.spring.io/spring-framework/reference/core/null-safety.html
- API Versioning in Spring: https://spring.io/blog/2025/09/16/api-versioning-in-spring/
- HTTP Service Client Enhancements: https://spring.io/blog/2025/09/23/http-service-client-enhancements
- The state of HTTP clients in Spring: https://spring.io/blog/2025/09/30/the-state-of-http-clients-in-spring/
- OpenTelemetry with Spring Boot: https://spring.io/blog/2025/11/18/opentelemetry-with-spring-boot/
- Spring Boot 4.1 Release Notes: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.1-Release-Notes
- Spring Boot 4.2 Release Notes: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes
