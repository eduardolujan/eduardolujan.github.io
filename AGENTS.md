# AGENTS.md

Project: bilingual (EN default, ES secondary) static site for Eduardo Luján Pérez.
Stack: Astro 7 + Tailwind 3 + TypeScript. Deploy target: GitHub Pages via Actions.

## Rules

- English is the default locale at `/`; Spanish lives under `/es/`. Never change that mapping.
- All user-facing copy exists in both languages. Add new keys to `src/i18n/ui.ts`, not inline translates.
- Professional claims must be verifiable (CV, LinkedIn, public GitHub). Never invent roles, metrics or certifications.
- No client-side framework islands. Vanilla `<script>` only, and only when necessary.
- Keep the design tokens in `src/styles/global.css` (`#000`, `#0A0A0A`, `#111`, `#262626`, `#FAFAFA`, `#A1A1AA`, `#10B981`).
- No backend, database, auth or paid services. Static output only.
- Never commit CVs, LinkedIn exports, credentials or employer-confidential material.

## Commands

```bash
npm run dev
npm run check
npm run build
npm test
```

## Definition of done

`npm run build && npm test` passes, both locales render, canonical/hreflang present, and
no placeholder text (`Your Name`, `example.com`, `formspree`) survives in `dist/`.
