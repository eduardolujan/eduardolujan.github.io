# PROGRESS

_Last updated: 2026-12-06_

## Done

- [x] Phase 1 — user input collected (CV path, LinkedIn URL, canonical = root domain, Chrome/GoDaddy authorization, AI processing authorized).
- [x] Phase 2 — environment verified (git 2.49, gh 2.98 as `eduardolujan`, Node 24 via nvm, Python 3.15, Chrome).
- [x] Phase 3 — official Darkminimal source (`Gothsec/dark-minimal`, MIT) cloned, dependencies installed, original build verified.
- [x] Phase 4 — independent local repo + public remote `eduardolujan/eduardolujan.github.io`, `main`, origin configured, initial commit pushed.
- [x] Phase 5 (partial) — CV extracted locally, sanitised, parsed. Public GitHub repos inspected via API.
- [x] Phase 6 — bilingual site: home, about, experience, expertise, résumé, projects, blog, contact, 404; SEO, JSON-LD, sitemap, RSS, i18n.
- [x] Phase 7 — `astro check` 0 errors, production build 27 pages, smoke tests passing.
- [x] Phase 8 — `deploy.yml` + `ci.yml` written; first deployment to GitHub Pages succeeded (live at the `github.io` URL).
- [x] Phase 9 — five advanced engineering articles (Kafka, DDD, Spring Boot 3 in production, Java 17→21, Spring Boot 2.6→3.x) in EN and ES, with code, Mermaid, tables and RSS.
- [x] Phase 10 — ATS résumé: two pages, selectable text, standard headings, keyword line, downloadable PDF verified with text extraction.
- [x] Phase 11 — `scripts/prose-check.mjs` flags stock phrases, uniform rhythm and bullet-list tells in the articles.

## Blockers

- **GoDaddy domain**: still not provided. Required for canonical URL, DNS plan and HTTPS.
- **LinkedIn**: no browser automation (no Chrome DevTools/Playwright MCP in this session). Read-only export not received.
- **DNS application**: cannot be executed without either a browser MCP session or the domain + explicit approval of the record table.
- **English level**: CV says `[Specify level]`; site currently states "Professional working proficiency" — needs confirmation.
- **Location**: site states "Remote" only; add a city/country if desired.
- **Publishing**: 17 files (articles, ATS résumé, PDF, prose check) are committed locally but not pushed. Production still serves the previous build.

## Decisions

- Removed React islands (LetterGlitch, LikeButton, SkillsList) and Firebase: not needed for a content site, reduces JS and removes a third-party dependency.
- Contact is link-based (email/LinkedIn) instead of Formspree: no third party, no spam vector.
- The blog publishes five authored technical articles. The older `event-boundaries-in-payments` piece stays `draft: true` as a pipeline example.
- Articles follow a human editorial pass: first person, varied rhythm, no company names, no invented employers, clients or metrics.
- Résumé is printable HTML plus a generated ATS-friendly PDF committed under `public/`.
- Mermaid renders client-side, only on articles that contain diagrams.

## Next

1. Approve and push the current work; verify the deployed blog and résumé.
2. Configure the custom domain in GitHub Pages and apply the DNS plan at GoDaddy.
3. Enable HTTPS, then verify canonical URLs, sitemap and RSS on the custom domain.
4. Close or ignore the Dependabot PRs that try to move Tailwind to v4.
