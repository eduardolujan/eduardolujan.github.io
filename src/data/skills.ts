export interface SkillGroup {
  title: { en: string; es: string };
  items: string[];
}

export const skillGroups: SkillGroup[] = [
  {
    title: { en: "Languages", es: "Lenguajes" },
    items: ["Java 8 / 11 / 17 / 21", "Python", "Go", "C#", "SQL"],
  },
  {
    title: { en: "Frameworks & runtime", es: "Frameworks y runtime" },
    items: ["Spring Boot", "Spring MVC", "Spring Data JPA / Hibernate", "Spring Security", "Spring Kafka", "Micronaut", "Django / Flask", "FastAPI"],
  },
  {
    title: { en: "Architecture", es: "Arquitectura" },
    items: ["Domain-Driven Design", "Event-Driven Architecture", "Modular Monolith", "Microservices", "Onion / Clean Architecture", "Vertical Slicing", "Anti-Corruption Layer", "Branch by Abstraction", "REST API design", "Saga / 2PC / TCC"],
  },
  {
    title: { en: "Messaging & streaming", es: "Mensajería y streaming" },
    items: ["Apache Kafka", "RabbitMQ", "AWS SQS", "Debezium (CDC)"],
  },
  {
    title: { en: "Data", es: "Datos" },
    items: ["PostgreSQL", "MySQL", "Oracle", "MongoDB", "Redis", "AWS Aurora"],
  },
  {
    title: { en: "Testing", es: "Testing" },
    items: ["JUnit 5", "Mockito", "JGiven", "pytest", "TDD", "Integration & E2E testing"],
  },
  {
    title: { en: "Build & delivery", es: "Build y entrega" },
    items: ["Maven", "Gradle", "Jenkins", "GitHub Actions", "Docker", "Kubernetes / OpenShift"],
  },
  {
    title: { en: "Cloud", es: "Cloud" },
    items: ["AWS (SQS, S3, SSM, Aurora)", "GCP", "Feature flags (LaunchDarkly)"],
  },
];

export const domains = {
  en: ["Fintech & payments", "Education platforms", "Investment management", "Insurance data", "E-commerce"],
  es: ["Fintech y pagos", "Plataformas educativas", "Gestión de inversiones", "Datos de seguros", "E-commerce"],
};

export const principles = {
  en: [
    { title: "Boundaries before frameworks", body: "Domain boundaries decide how a system ages. Frameworks are replaceable; a wrong boundary is not." },
    { title: "Make change cheap", body: "Branch by abstraction, CDC and versioned rules let large systems evolve without big-bang rewrites or downtime." },
    { title: "Correctness is a feature", body: "In money-moving systems, idempotency, auditability and failure recovery are part of the product, not an afterthought." },
    { title: "Simplicity is engineered", body: "The cheapest distributed system is often the one you did not need. Monoliths are a legitimate architectural choice." },
  ],
  es: [
    { title: "Primero los límites, después los frameworks", body: "Los límites de dominio determinan cómo envejece un sistema. Los frameworks se reemplazan; un límite mal trazado, no." },
    { title: "Hacer barato el cambio", body: "Branch by abstraction, CDC y reglas versionadas permiten evolucionar sistemas grandes sin reescrituras big-bang ni downtime." },
    { title: "La correctitud es una feature", body: "En sistemas que mueven dinero, la idempotencia, la auditabilidad y la recuperación ante fallas son parte del producto." },
    { title: "La simplicidad se ingeniería", body: "El sistema distribuido más barato suele ser el que no hacía falta. El monolito es una decisión arquitectónica legítima." },
  ],
};
