export interface Role {
  company: string;
  period: string;
  title: { en: string; es: string };
  summary: { en: string; es: string };
  highlights: { en: string[]; es: string[] };
  stack: string[];
  current?: boolean;
}

export const roles: Role[] = [
  {
    company: "Clara",
    period: "2024 — Present",
    current: true,
    title: { en: "Senior Backend Engineer / Tech Lead", es: "Ingeniero Backend Senior / Tech Lead" },
    summary: {
      en: "Multi-market fintech platform (Mexico, Brazil, Colombia) on Java 17/21 and Spring Boot, applying Domain-Driven Design and event-driven architecture.",
      es: "Plataforma fintech multimercado (México, Brasil, Colombia) sobre Java 17/21 y Spring Boot, aplicando Domain-Driven Design y arquitectura orientada a eventos.",
    },
    highlights: {
      en: [
        "Evolved business-critical services across four independent PostgreSQL schemas with multi-datasource routing.",
        "Built asynchronous domain-event flows with Spring Kafka — listeners, producers and audit trails for every transaction.",
        "Introduced Redis (Redisson) distributed locking for high-volume transaction processing and LaunchDarkly flags for market-specific rollouts.",
        "Contributed to a Java 21 modular monolith with explicit domain boundaries and versioned, zero-downtime business-rule rollouts.",
        "Built idempotent batch workflows for transaction re-evaluation, with correlation-ID observability and failure recovery.",
      ],
      es: [
        "Evolucioné servicios críticos de negocio sobre cuatro esquemas PostgreSQL independientes con enrutamiento multi-datasource.",
        "Construí flujos asíncronos de eventos de dominio con Spring Kafka — listeners, productores y trazas de auditoría por transacción.",
        "Introduje locking distribuido con Redis (Redisson) para procesamiento transaccional de alto volumen y feature flags con LaunchDarkly para rollouts por mercado.",
        "Contribuí a un monolito modular en Java 21 con límites de dominio explícitos y despliegue versionado de reglas de negocio sin downtime.",
        "Construí procesos batch idempotentes para reevaluación de transacciones, con observabilidad por correlation-ID y recuperación ante fallas.",
      ],
    },
    stack: ["Java 17/21", "Spring Boot", "Spring Kafka", "PostgreSQL", "Redis / Redisson", "AWS SQS", "S3", "SSM", "Kubernetes / OpenShift", "LaunchDarkly", "MapStruct"],
  },
  {
    company: "Platzi",
    period: "Feb 2023 — Jan 2024",
    title: { en: "Software Architect / Tech Lead", es: "Arquitecto de Software / Tech Lead" },
    summary: {
      en: "Led the decoupling and consolidation of the payment platform for a multi-country education product.",
      es: "Lideré el desacople y la consolidación de la plataforma de pagos de un producto educativo multi-país.",
    },
    highlights: {
      en: [
        "Designed a transition architecture with event interception via CDC, legacy mimic, branch by abstraction and an anti-corruption layer.",
        "Migrated scattered payment domains into a centralised modular monolith with Onion Architecture — Java 21, Spring Boot 3 and AWS SQS.",
        "Reduced infrastructure cost by consolidating redundant microservices and Kubernetes workloads, and optimising AWS Aurora usage.",
        "Raised coverage and E2E confidence with JUnit, Mockito and JGiven, improving approved-transaction success across payment methods and countries.",
      ],
      es: [
        "Diseñé una arquitectura de transición con interceptación de eventos vía CDC, legacy mimic, branch by abstraction y anti-corruption layer.",
        "Migré dominios de pago dispersos a un monolito modular centralizado con Onion Architecture — Java 21, Spring Boot 3 y AWS SQS.",
        "Reduje costos de infraestructura consolidando microservicios y cargas de Kubernetes redundantes, y optimizando el uso de AWS Aurora.",
        "Aumenté cobertura y confianza E2E con JUnit, Mockito y JGiven, mejorando la tasa de transacciones aprobadas entre métodos y países.",
      ],
    },
    stack: ["Java 21", "Spring Boot 3", "DDD", "Onion Architecture", "Debezium CDC", "AWS SQS", "AWS Aurora", "Kubernetes", "JGiven"],
  },
  {
    company: "Columbus",
    period: "2021 — 2023",
    title: { en: "Senior Software Engineer / Tech Lead", es: "Ingeniero de Software Senior / Tech Lead" },
    summary: {
      en: "Modernised a legacy investment-management core without a big-bang rewrite.",
      es: "Modernicé un core legacy de gestión de inversiones sin una reescritura big-bang.",
    },
    highlights: {
      en: [
        "Designed a migration strategy with Branch by Abstraction, moving the core to Java 19 / Spring Boot 3 incrementally.",
        "Used Debezium CDC to synchronise real-time updates from the legacy Oracle database, evaluating Kafka and Redpanda as brokers.",
        "Established a modular monolith with Onion Architecture and vertical slicing, publishing domain events over RabbitMQ.",
        "Mentored the team into Java and TDD and ran architecture workshops to set new engineering standards.",
      ],
      es: [
        "Diseñé una estrategia de migración con Branch by Abstraction, llevando el core a Java 19 / Spring Boot 3 de forma incremental.",
        "Usé Debezium CDC para sincronizar en tiempo real los cambios desde la base Oracle legacy, evaluando Kafka y Redpanda como brokers.",
        "Establecí un monolito modular con Onion Architecture y vertical slicing, publicando eventos de dominio sobre RabbitMQ.",
        "Mentoreé al equipo en Java y TDD y coordiné talleres de arquitectura para fijar nuevos estándares de ingeniería.",
      ],
    },
    stack: ["Java 19", "Spring Boot 3", "Debezium", "Oracle", "RabbitMQ", "Kafka", "Redpanda", "DDD", "TDD"],
  },
  {
    company: "Michelada IO",
    period: "2020 — 2021",
    title: { en: "Senior Software Engineer", es: "Ingeniero de Software Senior" },
    summary: {
      en: "Backend for a social-media safety platform with hard third-party rate limits.",
      es: "Backend para una plataforma de seguridad en redes sociales con límites estrictos de terceros.",
    },
    highlights: {
      en: [
        "Built Python (Flask) and Go endpoints integrating the Twitter API under strict rate-limit constraints.",
        "Implemented Stripe payments and subscription management with reliable billing operations.",
        "Ran services on Kubernetes for scalability and high availability.",
      ],
      es: [
        "Construí endpoints en Python (Flask) y Go integrando la API de Twitter bajo límites de tasa estrictos.",
        "Implementé pagos y suscripciones con Stripe, con operaciones de facturación confiables.",
        "Operé los servicios sobre Kubernetes para escalabilidad y alta disponibilidad.",
      ],
    },
    stack: ["Python", "Flask", "Go", "Stripe", "Kubernetes", "Twitter API"],
  },
  {
    company: "Mobilender",
    period: "2019 — 2020",
    title: { en: "Senior Software Engineer / Tech Lead", es: "Ingeniero de Software Senior / Tech Lead" },
    summary: {
      en: "Fintech loan management for multiple financial institutions, with an emphasis on correctness.",
      es: "Gestión de créditos fintech para múltiples instituciones financieras, con foco en la correctitud.",
    },
    highlights: {
      en: [
        "Maintained loan-management systems in Python (Django/Flask) and PostgreSQL, optimising raw SQL queries.",
        "Raised unit-test coverage to 92% with pytest, achieving 100% accuracy on interest-calculation formulas and eliminating related failures.",
        "Led onboarding of new financial institutions with custom business rules; built Go automation and C#/.NET CRM and reporting integrations.",
        "Ran weekly engineering sessions to improve debugging practice and team technical agility.",
      ],
      es: [
        "Mantuve sistemas de gestión de créditos en Python (Django/Flask) y PostgreSQL, optimizando consultas SQL nativas.",
        "Elevé la cobertura de tests a 92% con pytest, logrando 100% de exactitud en fórmulas de cálculo de intereses y eliminando fallas asociadas.",
        "Lideré el onboarding de nuevas instituciones financieras con reglas de negocio a medida; construí automatización en Go e integraciones C#/.NET para CRM y reportes.",
        "Coordinar sesiones semanales de ingeniería para mejorar la práctica de debugging y la agilidad técnica del equipo.",
      ],
    },
    stack: ["Python", "Django", "Flask", "PostgreSQL", "pytest", "Go", "C#/.NET"],
  },
  {
    company: "Krieger IT Services and Consulting",
    period: "2018 — 2019",
    title: { en: "Senior Software Engineer", es: "Ingeniero de Software Senior" },
    summary: {
      en: "Payment gateway integration and secure data ingestion for insurance and financial clients.",
      es: "Integración de pasarelas de pago e ingesta segura de datos para clientes de seguros y finanzas.",
    },
    highlights: {
      en: [
        "Led a payment microservice (Java 11, Spring Boot) integrating Stripe, PayPal and BBVA gateways over RabbitMQ.",
        "Designed secure ingestion for confidential insurance data.",
        "Built client-information endpoints in Python/Flask on GCP with event-driven tracking via Cloud Functions.",
      ],
      es: [
        "Lideré un microservicio de pagos (Java 11, Spring Boot) integrando Stripe, PayPal y BBVA sobre RabbitMQ.",
        "Diseñé procesos de ingesta segura para datos confidenciales de seguros.",
        "Construí endpoints de gestión de clientes en Python/Flask sobre GCP, con tracking event-driven vía Cloud Functions.",
      ],
    },
    stack: ["Java 11", "Spring Boot", "RabbitMQ", "Stripe", "PayPal", "PostgreSQL", "SQL Server", "GCP"],
  },
];

export interface EarlierRole {
  company: string;
  period: string;
  note: { en: string; es: string };
}

export const earlierRoles: EarlierRole[] = [
  {
    company: "Kentriki",
    period: "2015 — 2018",
    note: {
      en: "Django/Python modules on AWS (EC2, SQS, Lambda, RDS, Elasticsearch) for an e-commerce platform.",
      es: "Módulos Django/Python sobre AWS (EC2, SQS, Lambda, RDS, Elasticsearch) para una plataforma de e-commerce.",
    },
  },
  {
    company: "Freelance",
    period: "2018",
    note: {
      en: "High-availability, fault-tolerant clustered architecture on AWS (EC2, PostgreSQL, ElastiCache, Elasticsearch, load balancing).",
      es: "Arquitectura cluster de alta disponibilidad y tolerante a fallos sobre AWS (EC2, PostgreSQL, ElastiCache, Elasticsearch, balanceo de carga).",
    },
  },
  {
    company: "EDI Consulting Services",
    period: "2013 — 2015",
    note: {
      en: "Backend platform and web services in C#/.NET for EDI file processing and client-specific format conversion.",
      es: "Plataforma backend y web services en C#/.NET para procesamiento de archivos EDI y conversión de formatos por cliente.",
    },
  },
  {
    company: "Osvil",
    period: "2013 — 2014",
    note: {
      en: "Python/Django application for real-time GPS truck tracking and logistics.",
      es: "Aplicación Python/Django para rastreo GPS de camiones y logística en tiempo real.",
    },
  },
  {
    company: "Narrow Cast",
    period: "2012 — 2015",
    note: {
      en: "Designed and administered high-availability clusters (Hyper-V / CentOS) for multiple clients.",
      es: "Diseñé y administré clusters de alta disponibilidad (Hyper-V / CentOS) para múltiples clientes.",
    },
  },
  {
    company: "Finkok",
    period: "2010 — 2012",
    note: {
      en: "E-invoicing web services and a Python/Django application validating invoices per Mexican SAT requirements, plus a native Android companion app.",
      es: "Web services de facturación electrónica y una aplicación Python/Django que validaba comprobantes según requisitos del SAT, más una app Android nativa.",
    },
  },
];
