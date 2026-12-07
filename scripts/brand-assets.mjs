#!/usr/bin/env node
/**
 * Generates the social preview and favicon from the site's design tokens.
 * Run after changing the name, role or domain: `node scripts/brand-assets.mjs`.
 */
import sharp from "sharp";

const BG = "#000000";
const INK = "#FAFAFA";
const MUTED = "#A1A1AA";
const ACCENT = "#10B981";
const LINE = "#262626";

const og = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${BG}"/>
  <rect x="40" y="40" width="1120" height="550" rx="24" fill="none" stroke="${LINE}"/>
  <rect x="40" y="40" width="6" height="550" rx="3" fill="${ACCENT}"/>

  <text x="96" y="130" font-family="SF Mono, Menlo, monospace" font-size="22" letter-spacing="6" fill="${ACCENT}">EDUARDO LUJÁN PÉREZ</text>

  <text x="96" y="250" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="76" font-weight="700" fill="${INK}">Software Architect</text>
  <text x="96" y="330" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="76" font-weight="700" fill="${INK}">&amp; Technical Leader</text>

  <rect x="96" y="378" width="72" height="4" fill="${ACCENT}"/>

  <text x="96" y="446" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="30" fill="${MUTED}">Architecting complexity. Engineering simplicity.</text>

  <text x="96" y="534" font-family="SF Mono, Menlo, monospace" font-size="20" fill="${MUTED}">Java · Spring Boot · Kafka · DDD · Distributed Systems</text>
  <text x="1104" y="534" text-anchor="end" font-family="SF Mono, Menlo, monospace" font-size="20" fill="${ACCENT}">eduardolujan.github.io</text>
</svg>`;

const icon = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="56" fill="${BG}"/>
  <rect x="10" y="10" width="236" height="236" rx="46" fill="none" stroke="${LINE}" stroke-width="2"/>
  <text x="128" y="166" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="96" font-weight="700" fill="${INK}">EL</text>
  <circle cx="128" cy="204" r="7" fill="${ACCENT}"/>
</svg>`;

await sharp(Buffer.from(og)).png().toFile("public/og.image.png");
await sharp(Buffer.from(icon)).png().toFile("public/favicon.png");

console.log("wrote public/og.image.png and public/favicon.png");
