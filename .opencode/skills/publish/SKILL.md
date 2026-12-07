---
name: publish
description: Use when releasing content or code changes to production in this repository. Covers the pre-flight checks, commit and push to main, monitoring the GitHub Actions deploy, verifying the live site and updating the Notion backlog.
---

# Publishing to production

Production is `https://eduardolujan.com`, served by GitHub Pages from `dist/` built by
`.github/workflows/deploy.yml` on every push to `main`. There is no separate release step:
a push to `main` is a production deployment.

## 0. Environment

Use Node 24; the system default is too old:

```bash
export PATH="$HOME/.nvm/versions/node/v24.11.0/bin:$PATH"
cd /Users/eduardo/Documents/projects/java/eduardolujan.github.io
```

## 1. Pre-flight

```bash
git status --porcelain                 # know exactly what will be published
node scripts/blog-index.mjs            # if articles changed
npm run prose                          # editorial check for blog content
npm run build                          # astro check + build
npm test                               # smoke tests against dist/
```

All checks must pass. If a post is scheduled, confirm its `pubDate`: a future date keeps it
hidden until that day (the workflow also runs daily at 06:00 UTC).

Before staging, run the `secrets-guard` checks (credential and personal-data scan of the
staged diff).

## 2. Commit

- One logical change per commit: content, domain/config and tooling separately.
- Message style: `type: short imperative summary`, for example
  `feat: publish six backlog articles with scheduled release`.
- Never commit `dist/`, `node_modules/`, `.astro/`, CVs, LinkedIn exports or credentials.

```bash
git add <files>
git diff --cached --stat
git commit -m "type: summary"
```

## 3. Push and monitor

```bash
git fetch origin && git rebase origin/main   # never force-push
git push origin main
```

Then watch the run instead of assuming success:

```bash
RUN=$(gh run list --workflow deploy.yml --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$RUN" --exit-status
```

`--exit-status` fails the command if the deploy fails. A failed build never deploys, so
production keeps serving the previous version.

## 4. Verify production

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://eduardolujan.com/
curl -s -o /dev/null -w '%{http_code}\n' https://eduardolujan.com/blog/<slug>/
curl -s https://eduardolujan.com/rss.xml | grep -c '<item>'
curl -s -o /dev/null -w '%{http_code}\n' https://eduardolujan.com/Eduardo-Lujan-Perez-Software-Architect.pdf
```

- New article: EN and ES URLs return 200.
- Future-dated article: returns 404 until its day. That is correct, not a bug.
- RSS includes the new item.
- Cached copies can linger (CDN 10 min, browsers longer): verify with `curl` or incognito
  before blaming the deploy.

## 5. Update Notion

In the Blog Article Backlog database update the row for each published article:

- `Status` -> Published
- `Blog URL` -> `https://eduardolujan.com/blog/<slug>/`
- `Publish Date`
- `GitHub URL` -> the Markdown file in the repo

Scheduled articles stay in Review until their date; nothing flips them automatically.

## Rollback

```bash
git revert <commit> && git push origin main
```

The workflow redeploys the reverted state. Do not touch DNS or the custom domain for a
content rollback.

## Never

- Force-push `main`.
- Change DNS or GitHub Pages domain settings as part of a content release.
- Publish unverified claims, secrets or private documents.
- Assume a push succeeded: always check the run and the live URL.
