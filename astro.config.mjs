// @ts-check
import { defineConfig } from "astro/config";
import tailwind from "@astrojs/tailwind";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://eduardolujan.github.io",
  integrations: [
    tailwind(),
    sitemap({
      i18n: { defaultLocale: "en", locales: { en: "en-US", es: "es-ES" } },
    }),
  ],
  i18n: {
    defaultLocale: "en",
    locales: ["en", "es"],
    routing: { prefixDefaultLocale: false },
  },
  markdown: {
    shikiConfig: { theme: "github-dark-default", wrap: true },
  },
  vite: {
    resolve: { alias: { "@": "/src", "@components": "/src/components" } },
  },
  output: "static",
  build: { inlineStylesheets: "auto" },
  devToolbar: { enabled: false },
  server: { host: true, port: 4321 },
});
