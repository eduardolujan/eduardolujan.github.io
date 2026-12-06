export interface Project {
  name: string;
  repo: string;
  description: { en: string; es: string };
  stack: string[];
}

export const projects: Project[] = [
  {
    name: "java-modular-monolith-2pc",
    repo: "https://github.com/eduardolujan/java-modular-monolith-2pc",
    description: {
      en: "A runnable reference for DDD, Hexagonal Architecture and a real XA/JTA two-phase commit in one JVM: orders and payments as bounded contexts writing to two PostgreSQL resource managers under one Narayana transaction.",
      es: "Referencia ejecutable de DDD, arquitectura hexagonal y un two-phase commit XA/JTA real en una sola JVM: orders y payments como bounded contexts escribiendo en dos resource managers PostgreSQL bajo una transacción Narayana.",
    },
    stack: ["Java 21", "Spring Boot", "Narayana", "PostgreSQL", "Docker"],
  },
  {
    name: "java-modular-monolith-3pc",
    repo: "https://github.com/eduardolujan/java-modular-monolith-3pc",
    description: {
      en: "An executable three-phase commit protocol with explicit message and durable participant states across two independently persisted services. An educational model, not a replacement for XA, Sagas or the outbox pattern.",
      es: "Protocolo three-phase commit ejecutable, con mensajes y estados durables explícitos entre dos servicios con persistencia independiente. Un modelo educativo, no un reemplazo de XA, Sagas u outbox.",
    },
    stack: ["Java 21", "PostgreSQL", "Docker Compose"],
  },
  {
    name: "tcc-distributed-transactions",
    repo: "https://github.com/eduardolujan/tcc-distributed-transactions",
    description: {
      en: "Try/Confirm/Cancel across independently persisted Order, Inventory and Payment services, focused on failure semantics and recovery rather than CRUD.",
      es: "Try/Confirm/Cancel entre servicios de Order, Inventory y Payment con persistencia independiente, enfocado en semántica de fallas y recuperación más que en CRUD.",
    },
    stack: ["Java 21", "Onion Architecture", "PostgreSQL", "Docker"],
  },
  {
    name: "distributed-transactions-2pc-3pc",
    repo: "https://github.com/eduardolujan/distributed-transactions-2pc-3pc",
    description: {
      en: "Side-by-side implementations of two-phase and three-phase commit, used to compare coordination cost, blocking behaviour and failure modes.",
      es: "Implementaciones lado a lado de two-phase y three-phase commit para comparar costo de coordinación, bloqueo y modos de falla.",
    },
    stack: ["Java", "Distributed systems"],
  },
  {
    name: "hexagonal_architecture_django",
    repo: "https://github.com/eduardolujan/hexagonal_architecture_django",
    description: {
      en: "Ports and adapters architecture applied to Django: domain logic decoupled from the ORM and delivery mechanisms, with interchangeable adapters and testable boundaries.",
      es: "Arquitectura de puertos y adaptadores aplicada a Django: lógica de dominio desacoplada del ORM y de los mecanismos de entrega, con adaptadores intercambiables y límites testeables.",
    },
    stack: ["Python", "Django", "DRF", "Hexagonal"],
  },
  {
    name: "exchange_rates",
    repo: "https://github.com/eduardolujan/exchange_rates",
    description: {
      en: "A containerised exchange-rate service with a reproducible local environment and an automated test suite.",
      es: "Servicio de tipos de cambio containerizado, con entorno local reproducible y suite de tests automatizada.",
    },
    stack: ["Python", "Docker", "pytest"],
  },
];

export const focusAreas = {
  en: [
    { title: "Software architecture", body: "Modular monoliths, DDD boundaries and migration strategies that survive real production constraints." },
    { title: "Distributed systems", body: "Event-driven flows, CDC, idempotency and transactional patterns where failure is the default assumption." },
    { title: "Fintech engineering", body: "Payments, lending and investment platforms where correctness, auditability and zero downtime are non-negotiable." },
    { title: "Technical leadership", body: "Architecture workshops, mentoring into Java and TDD, and standards that teams actually adopt." },
  ],
  es: [
    { title: "Arquitectura de software", body: "Monolitos modulares, límites DDD y estrategias de migración que sobreviven a las restricciones reales de producción." },
    { title: "Sistemas distribuidos", body: "Flujos orientados a eventos, CDC, idempotencia y patrones transaccionales donde la falla es la hipótesis por defecto." },
    { title: "Ingeniería fintech", body: "Pagos, créditos e inversiones donde la correctitud, la auditabilidad y el cero downtime no son negociables." },
    { title: "Liderazgo técnico", body: "Talleres de arquitectura, mentoría en Java y TDD, y estándares que los equipos realmente adoptan." },
  ],
};
