# eduardolujan.github.io

Personal branding site for **Eduardo Luján Pérez** — Software Architect & Technical Leader.

Built with Astro + TypeScript + Tailwind CSS, statically generated and deployed to GitHub Pages from `main`.

## Stack

- Astro 7 (static output, zero server)
- Tailwind CSS 3
- Astro Content Collections (Markdown) + Shiki highlighting
- `@astrojs/sitemap`, `@astrojs/rss`
- Mermaid diagrams, loaded on demand only on articles that use them
- GitHub Actions → GitHub Pages

## Local development

Requires Node 20+ (developed on Node 24).

```bash
npm ci
npm run dev        # http://localhost:4321
npm run check      # astro check (types + templates)
npm run build      # check + production build into dist/
npm test           # smoke tests against dist/
npm run prose      # editorial check for stock phrases and rhythm
```

## Structure

```
src/
├── config/site.ts        # name, role, contact links, navigation
├── i18n/                 # EN/ES dictionary + path helpers
├── data/                 # verified professional content (experience, skills, projects)
├── content/blog/{en,es}/ # Markdown articles per locale
├── layouts/              # Layout (SEO), Page (nav/footer), Post (article)
├── components/           # home, projects, contact, nav, footer, blog components
└── pages/                # EN routes at /, ES routes under /es/
```

## Publishing an article

1. Create `src/content/blog/en/my-slug.md` (and optionally `src/content/blog/es/my-slug.md`).
2. Frontmatter:

```yaml
---
title: "Where the boundary goes"
description: "One or two sentences used for SEO and cards."
pubDate: 2026-12-01
updatedDate: 2026-12-05   # optional
lang: en                  # en | es
tags: ["Software Architecture", "Kafka"]
draft: false              # true = never published
---
```

3. Use `##` / `###` headings to build the table of contents automatically.
4. Fence a `mermaid` block for architecture diagrams — it renders client-side, only on that page.
5. `npm run prose` to catch stock phrases and flat rhythm, then `npm run build && npm test`, commit and push. CI deploys automatically.
6. Tags are free-form strings, but keep them consistent across languages: the filter matches exact strings, and article tags link back to `/blog?tag=…`.

Drafts (`draft: true`) are excluded from production and from RSS. Set `PUBLIC_SHOW_DRAFTS=true`
with `npm run build` to preview them locally.

Scheduled publishing: a post with a future `pubDate` stays hidden until that date. The deploy
workflow runs daily at 06:00 UTC, so pushing an article dated next week publishes it on its own.
To publish several articles one per day, give each one a successive `pubDate` and push them together.

## Updating the résumé

- Professional content: `src/data/experience.ts`, `src/data/skills.ts`, `src/data/content.ts`.
- The printable résumé lives at `/resume` and `/es/resume` (browser's Print → Save as PDF).
- The downloadable ATS-friendly PDF is committed at
  `public/Eduardo-Lujan-Perez-Software-Architect.pdf` and linked from the résumé page.
  Regenerate it from `/resume` after content changes, then verify the extracted text: two A4
  pages, selectable text, correct reading order, no phone or postal address, and the keyword
  line present.

## Domain and deployment

Two files hold the canonical origin:

- `astro.config.mjs` → `site`
- `src/config/site.ts` → `SITE.url`

Change both when the custom domain is approved, then rebuild.

Deployment: `.github/workflows/deploy.yml` builds, type-checks, runs smoke tests and publishes
`dist/` to GitHub Pages. `ci.yml` runs the same checks on pull requests. A failing build never deploys.

## Rollback

- Site content: `git revert <commit> && git push`.
- DNS: restore the records from the private backup taken before any change (MX/SPF/DKIM/DMARC were preserved).

## Attribution

Design based on [Darkminimal](https://github.com/Gothsec/dark-minimal) by Andres Hernandez, MIT License.
The original MIT copyright notice is preserved in `LICENSE`.
