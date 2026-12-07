---
title: "Spring Boot 2.6 a 3.x: la migración que nadie presupuesta"
description: "Namespaces Jakarta, Spring Security 6, Hibernate 6, propiedades renombradas y Micrometer Tracing: un camino de actualización por etapas, seguro, de Spring Boot 2.6 a 3.x."
pubDate: 2026-12-05
lang: es
tags: ["Spring Boot", "Java", "Migration"]
draft: false
---

## Java 17 es la entrada

Spring Boot 3 no es una actualización menor. Spring Framework 6 fija el suelo en Java 17, y la pila se muda a Jakarta EE: Servlet 5.0 y Tomcat 10 en 3.0, Jakarta EE 10 y Servlet 6.0 desde 3.1. Ningún perfil lo desactiva. Ningún módulo de compatibilidad. `--release 11` compila hasta que una dependencia le entrega a la JVM un archivo de clase que se niega a cargar.

Si el servicio sigue en Java 11, el primer ticket es la JVM. Lo haría como cambio aparte: mezclar runtime y namespaces vuelve ambiguo cualquier stack trace.

## El corte de namespaces es el trabajo real

La parte mecánica es pasar de `javax.*` a `jakarta.*` en servlet, validation, persistence, annotation, mail, JMS y WebSocket. Mismos nombres de clase, otro paquete. El compilador atrapa casi todo.

Lo que no ve es el problema. Un jar transitivo compilado contra `javax.persistence` sigue referenciando ese paquete en ejecución. He visto dependencias que anuncian soporte para Boot 3 y por debajo arrastran un jar basado en `javax`. Las notas de versión mienten por omisión. Empieza con `jdeps` o un grep de `javax` sobre el classpath.

### OpenRewrite te da un borrador, no un merge

Ejecuta `org.openrewrite.java.spring.boot3.UpgradeSpringBoot_3_0`. Sube el POM padre, reescribe el namespace, actualiza el DSL de seguridad, migra propiedades y arregla imports. Revisa el diff. La receta es buena, no omnisciente.

No arregla una dependencia binaria que todavía trae clases `javax`. Actualízala, sustitúyela o pasa Eclipse Transformer sobre el jar en la compilación. La tercera funciona y esconde el problema real. Si la tomas, ponle fecha de caducidad en la lista de pendientes.

## No saltes directo a 3.0

2.6 → 3.0 en un commit te deja un conflicto largo y sin saber qué rompió el contexto. Pasa por 2.7: marca como obsoleto lo que 3.0 elimina y te da una base verde con la que comparar.

```mermaid
flowchart LR
  A[2.6.x<br/>javax.*] --> B[2.7.x<br/>última línea javax]
  B --> C[2.7 + OpenRewrite<br/>borrador Jakarta]
  C --> D[3.0.x<br/>Jakarta EE 9]
  D --> E[3.1+ / última 3.x<br/>Jakarta EE 10]
  B -.->|properties-migrator| B
  D -.->|properties-migrator| D
```

Mantén la compilación en verde en cada paso. Añade `spring-boot-properties-migrator` durante la migración. Registra las propiedades renombradas y eliminadas, y lo útil es la lista de las que ahora se ignoran en silencio. Silencio es peor que error. Quítalo antes de producción.

En 2.7, limpia los avisos de deprecación. La mayoría son la lista de eliminaciones de 3.0.

## Spring Security 6 no compila, y está bien

`WebSecurityConfigurerAdapter` desapareció. No hay `configure(HttpSecurity)` que sobrescribir: declaras un bean `SecurityFilterChain` y usas lambdas. `authorizeRequests` pasa a `authorizeHttpRequests`; `antMatchers` y `mvcMatchers`, a `requestMatchers`.

Antes, en 2.6:

```java
@Configuration
@EnableWebSecurity
public class SecurityConfig extends WebSecurityConfigurerAdapter {
    @Override
    protected void configure(HttpSecurity http) throws Exception {
        http.authorizeRequests()
                .antMatchers("/public/**").permitAll()
                .anyRequest().authenticated()
            .and()
            .formLogin();
    }
}
```

Después, en Security 6:

```java
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {
    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        return http
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/public/**").permitAll()
                        .anyRequest().authenticated())
                .formLogin(Customizer.withDefaults())
                .build();
    }
}
```

Hay dos valores por defecto que muerden. `authorizeHttpRequests` no permite el dispatcher `ERROR`, así que una petición fallida puede acabar en un 403 en la página de error. Permitir `DispatcherType.ERROR` suele ser la solución. CSRF sigue activo: correcto para sesiones de navegador, sorprendente para una API JSON. Si lo desactivas, escribe por qué.

En seguridad de métodos, `@EnableGlobalMethodSecurity(prePostEnabled = true)` pasa a `@EnableMethodSecurity`.

## Propiedades que se mudaron

`spring.redis.*` ahora es `spring.data.redis.*` en 3.0. Si se te escapa, Redis se ignora sin stack trace. `spring.datasource.driver-class-name` se infiere de la URL, así que un valor viejo puede tapar un driver equivocado. Las propiedades de Actuator también se consolidaron; el migrador encuentra qué se movió.

No pongas `spring.mvc.pathmatch.matching-strategy` de vuelta en `ant-path-matcher` para salvar un patrón viejo: MVC eliminó ese matcher en 3.0. Arregla el patrón.

Las barras finales son la trampa de cara al cliente. Framework 6 dejó de mapear `/orders/` a `/orders`. Puedes reactivarlo con `PathMatchConfigurer#setUseTrailingSlashMatch(true)`, pero yo lo trataría como parche y mapearía la barra donde haga falta.

| Cambio | Fallo típico | Solución |
|---|---|---|
| `javax.*` a `jakarta.*` | `NoClassDefFoundError` desde un jar transitivo | Actualizar o sustituir la dependencia; Transformer solo como puente temporal |
| Adaptador eliminado | `WebSecurityConfigurerAdapter` no compila | Bean `SecurityFilterChain` y DSL de lambdas |
| `authorizeRequests` | Deprecado y luego eliminado | `authorizeHttpRequests` y `requestMatchers` |
| `spring.redis.*` | Configuración de Redis ignorada en silencio | `spring.data.redis.*` |
| Barra final | 404 en `/resource/` | Mapeo explícito o activar la coincidencia con barra final |
| Tipado implícito de Hibernate 6 | Cambios de mapeo o DDL al arrancar | Fijar dialecto y tipos de columna |

## Hibernate 6 cambia comportamiento

Esta es la parte que dejaría para el final. La detección de dialecto mejoró, así que casi todos pueden quitar `spring.jpa.database-platform`. La generación de IDs no: `GenerationType.AUTO` ya no se comporta como el viejo valor basado en tabla en todas las bases, y puede aparecer una secuencia por entidad. Fija la estrategia.

El sistema de tipos se rediseñó. `@Type` se movió; las columnas JSON o de array pasan por `@JdbcTypeCode`, por ejemplo `SqlTypes.JSON`. El almacenamiento de zona horaria es explícito con `hibernate.timezone.default_storage`; elige `NORMALIZE_UTC` a conciencia, porque una columna vieja en hora local se desplazará. El analizador de consultas es más estricto: joins implícitos, parámetros posicionales y palabras reservadas que antes pasaban ahora fallan. Valida todas las named queries al arrancar.

## Sleuth se fue

Spring Cloud Sleuth está retirado. Micrometer Tracing lo sustituye, con puente a Brave u OpenTelemetry. Usa `micrometer-tracing-bridge-otel` y un exportador OTLP, o Brave si tu backend habla Zipkin. Mantén la propagación W3C para que `traceparent` sobreviva entre servicios y proxies. Un B3 por defecto cambia el contrato de cabeceras sin avisar. El muestreo es configuración: `management.tracing.sampling.probability`.

Las claves de correlación de logs cambiaron. Si tu patrón fija `X-B3-TraceId`, ahora está mal.

## Clientes, tests e imágenes nativas

Boot 3.0 trajo `@HttpExchange`; 3.2 añadió `RestClient`. Para código síncrono nuevo usaría `RestClient` con un cliente `@HttpExchange` y dejaría `WebClient` para lo reactivo. `RestTemplate` sigue valiendo; reescribirlo porque parece viejo es ruido.

JUnit 5 es la única línea soportada. Mockito es 4.x en 3.0 y 5.x después. `@MockBean` está deprecado en 3.x recientes a favor de `@MockitoBean` de Framework 6.2, así que la reescritura de tests va con la de la aplicación. Testcontainers se gana su sitio: la deriva entre la base local y CI es lo que esconde un cambio de mapeo de Hibernate.

Las imágenes nativas son otro proyecto. AOT necesita hints de reflexión, recursos y proxies, y las librerías que reflexionan en dinámico fallan en ejecución. `RuntimeHintsRegistrar` y `@RegisterReflectionForBinding` no son gratis. Si el grafo no está limpio, nativo es una distracción.

El POM padre y el starter de validación suelen ser todo lo que hace falta:

```xml
<parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.3.0</version>
</parent>

<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-validation</artifactId>
</dependency>
```

Trae `jakarta.validation-api` y Hibernate Validator 8; el BOM controla las versiones. No dejes `javax.validation:validation-api` al lado.

## Qué haría después

Mover el runtime a Java 17 como cambio propio. Luego 2.6 → 2.7, avisos limpios. OpenRewrite, auditar el classpath en busca de `javax`, y después 3.0. Seguridad e Hibernate merecen revisiones separadas; un build verde no dice nada de ninguno. Mantener el migrador hasta la semana previa al release, fijar la estrategia de IDs y el almacenamiento de zona horaria, y sustituir Sleuth antes de tocar los paneles de trazas.

Son dos semanas si el grafo es pequeño y un trimestre si no. El error es llamarlo actualización de versión.
