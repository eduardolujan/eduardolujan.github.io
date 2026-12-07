#!/usr/bin/env node
/**
 * Prose check for blog articles.
 *
 * Flags the tells that make technical writing read as machine-generated:
 * stock phrases, uniform rhythm, bold-lead bullet lists and em-dash spam.
 * It is a heuristic, not a verdict. Warnings are printed for a human to judge.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = "src/content/blog";

const PHRASES = [
  "delve",
  "landscape",
  "fast-paced",
  "it's important to note",
  "it is important to note",
  "moreover",
  "furthermore",
  "in conclusion",
  "let's dive in",
  "let us dive in",
  "game-changer",
  "game changer",
  "robust",
  "seamless",
  "unlock",
  "leverage",
  "navigate the complexities",
  "tapestry",
  "testament",
  "ever-evolving",
  "cutting-edge",
  "state-of-the-art",
  "plays a vital role",
  "at the end of the day",
  "in today's",
  "embark",
  "meticulous",
  "intricate",
  "underscores",
  "pivotal",
  "elevate",
  "empower",
];

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else if (entry.name.endsWith(".md")) out.push(path);
  }
  return out;
}

function body(text) {
  const match = text.match(/^---\n[\s\S]*?\n---\n/);
  return match ? text.slice(match[0].length) : text;
}

function proseOnly(md) {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/^#{1,6} .*$/gm, " ")
    .replace(/\|[^\n]*\|/g, " ")
    .replace(/^\s*[-*] .*$/gm, " ")
    .replace(/\[[^\]]*\]\([^)]*\)/g, " ");
}

function sentences(md) {
  return proseOnly(md)
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.split(" ").length > 2);
}

const files = (await walk(ROOT)).sort();
let failures = 0;

for (const file of files) {
  const raw = await readFile(file, "utf8");
  const md = body(raw);
  const issues = [];

  for (const phrase of PHRASES) {
    const hits = md.toLowerCase().split(phrase).length - 1;
    if (hits > 0) issues.push(`stock phrase "${phrase}" ×${hits}`);
  }

  const s = sentences(md);
  const lengths = s.map((x) => x.split(/\s+/).length);
  const mean = lengths.reduce((a, b) => a + b, 0) / Math.max(lengths.length, 1);
  const variance =
    lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(lengths.length, 1);
  const stdev = Math.sqrt(variance);
  const short = lengths.filter((n) => n <= 8).length;

  if (stdev < 5) issues.push(`uniform sentence rhythm (stdev ${stdev.toFixed(1)} words)`);
  if (short / Math.max(lengths.length, 1) < 0.12)
    issues.push("almost no short sentences (under 12%)");

  const words = proseOnly(md).split(/\s+/).filter(Boolean).length;
  const emDashes = (md.match(/—/g) ?? []).length;
  if (words > 300 && (emDashes / words) * 1000 > 8)
    issues.push(`em-dash density ${((emDashes / words) * 1000).toFixed(1)} per 1k words`);

  const bullets = md.match(/^\s*[-*] /gm) ?? [];
  const boldLead = md.match(/^\s*[-*] \*\*[^*]+\*\*/gm) ?? [];
  if (bullets.length >= 8 && boldLead.length / bullets.length > 0.5)
    issues.push("more than half the bullets use bold lead-ins");

  const headings = md.match(/^#{2,3} .*$/gm) ?? [];
  if (headings.length >= 5) {
    const endingWithStop = headings.filter((h) => /[.!?]$/.test(h)).length;
    if (endingWithStop / headings.length > 0.6)
      issues.push("most headings end with a full stop");
  }

  if (/^## .*conclusion/im.test(md)) issues.push('section titled "Conclusion"');

  const label = file.replace(`${ROOT}/`, "");
  if (issues.length) {
    failures += 1;
    console.log(`\n${label} (${words} words, ${s.length} sentences)`);
    for (const issue of issues) console.log(`  - ${issue}`);
  }
}

if (failures) {
  console.log(`\n${failures} file(s) need editing.`);
  process.exitCode = 1;
} else {
  console.log(`Clean: ${files.length} article(s), no stock phrases or rhythm tells.`);
}
