#!/usr/bin/env node
/**
 * Generates a machine-readable index of the blog articles and writes it into
 * the blog skill: .opencode/skills/blog/index.json
 *
 * Usage: node scripts/blog-index.mjs
 * The JSON is easy to filter later, for example:
 *   jq '.articles[] | select(.lang == "en" and (.tags | index("Java")))' .opencode/skills/blog/index.json
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const CONTENT = join(ROOT, "src/content/blog");
const OUT_DIR = join(ROOT, ".opencode/skills/blog");
const OUT = join(OUT_DIR, "index.json");

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!m) continue;
    const [, key, rawValue] = m;
    let value = rawValue.trim();
    if (!value) continue;
    if (value.startsWith("[")) {
      try {
        value = JSON.parse(value.replace(/'/g, '"'));
      } catch {
        value = value.slice(1, -1).split(",").map((v) => v.trim().replace(/^["']|["']$/g, ""));
      }
    } else if (value === "true" || value === "false") {
      value = value === "true";
    } else {
      value = value.replace(/^["']|["']$/g, "");
    }
    data[key] = value;
  }
  return data;
}

const articles = walk(CONTENT)
  .filter((file) => file.endsWith(".md"))
  .map((file) => {
    const raw = readFileSync(file, "utf8");
    const fm = parseFrontmatter(raw);
    if (!fm) return null;
    const body = raw.replace(/^---[\s\S]*?---/, "");
    const slug = file.split("/").pop().replace(/\.md$/, "");
    return {
      slug,
      lang: fm.lang ?? "en",
      file: relative(ROOT, file),
      title: fm.title ?? "",
      description: fm.description ?? "",
      pubDate: fm.pubDate ?? "",
      updatedDate: fm.updatedDate ?? null,
      draft: fm.draft === true,
      tags: Array.isArray(fm.tags) ? fm.tags : [],
      words: body.split(/\s+/).filter(Boolean).length,
    };
  })
  .filter(Boolean)
  .sort((a, b) => String(b.pubDate).localeCompare(String(a.pubDate)) || a.slug.localeCompare(b.slug));

const tags = {};
for (const article of articles) {
  for (const tag of article.tags) tags[tag] = (tags[tag] ?? 0) + 1;
}

const index = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  total: articles.length,
  published: articles.filter((a) => !a.draft).length,
  drafts: articles.filter((a) => a.draft).length,
  languages: {
    en: articles.filter((a) => a.lang === "en").length,
    es: articles.filter((a) => a.lang === "es").length,
  },
  tags: Object.fromEntries(Object.entries(tags).sort((a, b) => b[1] - a[1])),
  articles,
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, JSON.stringify(index, null, 2) + "\n");
console.log(`wrote ${relative(ROOT, OUT)}: ${index.total} articles (${index.languages.en} en, ${index.languages.es} es)`);
