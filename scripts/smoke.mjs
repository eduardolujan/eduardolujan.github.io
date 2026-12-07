import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const DIST = "dist";
const errors = [];
const pages = [];

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (entry.name.endsWith(".html")) pages.push(path);
  }
}

const exists = async (p) => {
  try {
    const files = await readdir(p);
    return files.includes("index.html");
  } catch {
    return false;
  }
};

const required = [
  "index.html",
  "about/index.html",
  "experience/index.html",
  "expertise/index.html",
  "resume/index.html",
  "projects/index.html",
  "blog/index.html",
  "contact/index.html",
  "es/index.html",
  "es/resume/index.html",
  "es/blog/index.html",
  "404.html",
  "rss.xml",
  "es/rss.xml",
  "sitemap-index.xml",
  "robots.txt",
  "llms.txt",
  "og.image.png",
  "favicon.png",
  "Eduardo-Lujan-Perez-Software-Architect.pdf",
];

const forbidden = [
  "Your Name",
  "your@email",
  "example.com",
  "formspree",
  "darkminimal.vercel.app",
  "lorem ipsum",
  "Project One",
  "Your country",
  "[Specify level",
];

await walk(DIST);

for (const file of required) {
  await readFile(join(DIST, file)).catch(() => errors.push(`missing required file: ${file}`));
}

for (const page of pages) {
  const html = await readFile(page, "utf8");
  const rel = page.replace(`${DIST}/`, "");
  const isNoindex = /name="robots" content="noindex/.test(html);
  if (!/<title>[^<]{10,}<\/title>/.test(html)) errors.push(`${rel}: missing or short <title>`);
  if (!/name="description" content="[^"]{30,}"/.test(html)) errors.push(`${rel}: missing meta description`);
  if (!/rel="canonical" href="https:\/\//.test(html)) errors.push(`${rel}: missing canonical`);
  if (!isNoindex && (!/hreflang="es"/.test(html) || !/hreflang="en"/.test(html))) errors.push(`${rel}: missing hreflang pair`);
  if (!/application\/ld\+json/.test(html)) errors.push(`${rel}: missing JSON-LD`);
  if (!/<h1[\s>]/.test(html)) errors.push(`${rel}: missing h1`);
  if (!/<html lang="(en|es)"/.test(html)) errors.push(`${rel}: missing html lang`);
  for (const bad of forbidden) if (html.includes(bad)) errors.push(`${rel}: placeholder text "${bad}"`);

  for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) {
    const clean = decodeURI(href.replace(/\/$/, ""));
    const target = clean === "" ? "index.html" : clean;
    const ok =
      extname(target) !== "" ||
      (await exists(join(DIST, target))) ||
      (await exists(join(DIST, target + ".html"))) ||
      target === "/404";
    const asFile = await readFile(join(DIST, target === "/404" ? "404.html" : target)).then(() => true).catch(() => false);
    if (!ok && !asFile) errors.push(`${rel}: broken internal link ${href}`);
  }
}

// Text assets can leak template copy just as easily as HTML.
for (const file of ["llms.txt", "robots.txt", "rss.xml", "es/rss.xml", "sitemap-index.xml"]) {
  const text = await readFile(join(DIST, file), "utf8").catch(() => "");
  if (!text) continue;
  for (const bad of forbidden) {
    if (text.includes(bad)) errors.push(`${file}: placeholder text "${bad}"`);
  }
}

const drafts = pages.filter((p) => p.includes("event-boundaries"));
if (drafts.length) errors.push(`draft article leaked into production build: ${drafts.join(", ")}`);

if (errors.length) {
  console.error(`FAIL — ${errors.length} issue(s):`);
  for (const e of errors.slice(0, 25)) console.error(` - ${e}`);
  process.exit(1);
}
console.log(`PASS — ${pages.length} pages, ${required.length} required artifacts, 0 broken links, 0 placeholders.`);
