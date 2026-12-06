export const SITE = {
  url: "https://eduardolujan.github.io",
  name: "Eduardo Luján Pérez",
  shortName: "Eduardo Luján",
  email: "eduardo.lujan.p@gmail.com",
  github: "https://github.com/eduardolujan",
  linkedin: "https://www.linkedin.com/in/eduardolujan/",
  ogImage: "/og.image.png",
  location: { en: "Remote", es: "Remoto" },
  role: {
    en: "Software Architect & Technical Leader",
    es: "Arquitecto de Software y Líder Técnico",
  },
  slogan: {
    en: "Architecting complexity. Engineering simplicity.",
    es: "Arquitecto la complejidad. Ingeniería para la simplicidad.",
  },
} as const;

export const NAV = [
  { key: "home", path: "/" },
  { key: "about", path: "/about" },
  { key: "experience", path: "/experience" },
  { key: "resume", path: "/resume" },
  { key: "projects", path: "/projects" },
  { key: "blog", path: "/blog" },
  { key: "contact", path: "/contact" },
] as const;

export type NavKey = (typeof NAV)[number]["key"];
