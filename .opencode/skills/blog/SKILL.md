---
name: blog
description: Use when writing, editing, indexing or publishing blog articles in this repository. Covers the bilingual editorial workflow, the article index in index.json, tag taxonomy and scheduled publication.
---

# Engineering blog workflow

Articles live in `src/content/blog/{en,es}/<slug>.md` and share the same slug across
languages. The index in `index.json` (next to this skill) is a generated snapshot of every
article with its metadata, so you can find things without scanning the folder.

## The index

Regenerate it after adding, editing or removing articles:

```bash
node scripts/blog-index.mjs
```

Query it with jq instead of reading all files:

```bash
jq '.articles[] | select(.lang == "en" and (.tags | index("Java"))) | {slug, title, pubDate}' .opencode/skills/blog/index.json
jq '.tags' .opencode/skills/blog/index.json          # tag counts
jq '.articles[] | select(.draft)' .opencode/skills/blog/index.json
```

Fields per article: `slug`, `lang`, `file`, `title`, `description`, `pubDate`,
`updatedDate`, `draft`, `tags`, `words`.

The index carries `schema: 1` and is meant as a stable interface: a future generation
system will read it, so fields are only added, never renamed or removed. Bump `schema`
if a breaking change is unavoidable.

## Writing an article

1. Read two or three existing articles first; match their voice, not their topic.
2. Frontmatter schema (see `src/content.config.ts`): `title`, `description`, `pubDate`,
   `updatedDate?`, `lang: en|es`, `tags[]`, `draft`, `cover?`.
3. Write both locales. English uses British spelling; Spanish is neutral technical.
4. First-person engineer voice. No stock AI phrases, no company names, no invented
   metrics. Distinguish stable / preview / incubating features and name the JDK version.
5. Code blocks and Mermaid diagrams are identical in both languages; prose is not
   translated word by word.
6. Tags stay in English in both locales; reuse existing tags so the filter stays connected.
7. Run `node scripts/blog-index.mjs` and `npm run prose`, then `npm run build && npm test`.

## Publishing

- `draft: true` hides an article from production and RSS.
- A future `pubDate` hides it until that date; the deploy workflow rebuilds daily at
  06:00 UTC. Push articles dated one per day to publish them automatically.
- After deploying, record the URL in the Notion backlog entry for that article.

## Do not

- Overwrite or rename an existing article without checking the index first.
- Publish unverified benchmark numbers or performance claims.
- Mention employers, clients, consultancies or cloud vendors.
