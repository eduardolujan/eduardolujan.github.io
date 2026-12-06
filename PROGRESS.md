# PROGRESS

_Last updated: 2026-12-06_

## Done

- [x] Phase 1 — user input collected (CV path, LinkedIn URL, canonical = root domain, Chrome/GoDaddy authorization, AI processing authorized).
- [x] Phase 2 — environment verified (git 2.49, gh 2.98 as `eduardolujan`, Node 24 via nvm, Python 3.15, Chrome).
- [x] Phase 3 — official Darkminimal source (`Gothsec/dark-minimal`, MIT) cloned, dependencies installed, original build verified.
- [x] Phase 4 — independent local repo + public remote `eduardolujan/eduardolujan.github.io`, `main`, origin configured, initial commit pushed.
- [x] Phase 5 (partial) — CV extracted locally, sanitised, parsed. Public GitHub repos inspected via API.
- [x] Phase 6 — bilingual site: home, about, experience, expertise, résumé, projects, blog, contact, 404; SEO, JSON-LD, sitemap, RSS, i18n.
- [x] Phase 7 (partial) — `astro check` 0 errors, production build 17 pages, smoke tests passing.
- [x] Phase 8 (partial) — `deploy.yml` + `ci.yml` written; DNS/GitHub Pages not yet configured.

## Blockers

- **GoDaddy domain**: still not provided. Required for canonical URL, DNS plan and HTTPS.
- **LinkedIn**: no browser automation (no Chrome DevTools/Playwright MCP in this session). Read-only export not received.
- **DNS application**: cannot be executed without either a browser MCP session or the domain + explicit approval of the record table.
- **English level**: CV says `[Specify level]`; site currently states "Professional working proficiency" — needs confirmation.
- **Location**: site states "Remote" only; add a city/country if desired.

## Decisions

- Removed React islands (LetterGlitch, LikeButton, SkillsList) and Firebase: not needed for a content site, reduces JS and removes a third-party dependency.
- Contact is link-based (email/LinkedIn) instead of Formspree: no third party, no spam vector.
- Blog ships empty on purpose (no fabricated articles); two drafts validate the pipeline and stay unpublished.
- Résumé is printable HTML; no public PDF until approved.

## Next

1. Publish + deploy once content is approved.
2. Configure GitHub Pages (`build_type: workflow`).
3. Domain verification TXT + DNS A/AAAA/CNAME plan, then apply.
4. Enable HTTPS and verify production.
