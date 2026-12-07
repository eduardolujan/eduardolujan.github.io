# Editorial style guide

Style rules for Eduardo Luján's Java engineering blog. Follow them when writing or
reviewing any article.

## Voice

- Professional and approachable, educational rather than academic.
- First-person engineer: opinionated only when evidence supports it.
- Lead with a concrete problem, not with a definition.
- Light humour is allowed; never force it.
- No marketing language, no artificial controversy, no filler.

## Article structure

1. **Title**: concrete engineering object, often with a promise ("step by step",
   "under the hood", "what actually changed"). Questions are fine when the topic is
   genuinely uncertain. Avoid misleading clickbait.
2. **Hook**: a production scenario, a misconception or an architectural dilemma within
   the first three paragraphs.
3. **The problem**: why it matters and when it becomes relevant.
4. **Why conventional solutions fail**: what breaks under real constraints.
5. **Concepts**: define only what the experiment needs, in a short list.
6. **Technical deep dive**: JVM, OS, networking, database or distributed-systems
   mechanics behind the symptom.
7. **Implementation**: executable example with exact versions and commands.
8. **Evidence**: real output, measurements or diagrams; label what is pending.
9. **Interpretation**: what the evidence shows and what it does not prove.
10. **Trade-offs**: alternatives with their advantages, costs and failure modes.
11. **Production recommendations**: when to use it and when not to.
12. **Common mistakes**: antipatterns and misconceptions.
13. **Conclusion**: the architectural lesson plus an open technical question.
14. **References**: verified primary sources.

## Technical depth

- Name exact tools, versions and flags (`openjdk 21.0.6`, `-Djdk.tracePinnedThreads=full`).
- Show real command output instead of describing it.
- Connect each symptom to its underlying mechanism.
- Distinguish stable, preview, incubating and proposed features; name the JDK version.
- Prefer one verified experiment over three vague claims.
- Never fabricate benchmarks, incidents or personal experiences. Hypothetical scenarios
  must be labelled as such.

## Readability

- Short paragraphs, one idea each.
- Lists only for definitions, options or steps; not for everything.
- Code blocks and diagrams break long explanations.
- Spanish articles use English technical terms inline when they are clearer
  (pinning, carrier threads, sharding). Do not translate code, identifiers or diagram labels.
- English version uses British spelling.

## Visual content

- Mermaid for flows, sequences, states and memory layouts; keep diagrams in English in
  both locales.
- Tables for comparisons and decision matrices.
- No decorative images. Every diagram must teach something.

## SEO

- Title and description concrete and specific; no keyword stuffing.
- Reuse the existing tag taxonomy (tags stay in English in both locales).
- Internal links to related articles; external links only to primary sources.

## LinkedIn format

Short-form, one idea per post. Two proven formats:

1. **Announcement**: audience pain → what was built → bullet route through the resource
   → CTA with a question and a link.
2. **Architecture puzzle**: concrete production scenario → the constraint that changes
   the answer → 4 numbered options, all defensible → "only one fits every constraint"
   → CTA to the solution.

Short lines, arrows (→), numbered options, occasional bold, 3–6 bilingual hashtags.
Never publish to LinkedIn automatically.

## House rules for this blog

- No employer, client, consultancy or cloud-vendor names.
- Do not attribute fictional production incidents to the author.
- Frontmatter schema: `title`, `description`, `pubDate`, `updatedDate?`, `lang`, `tags[]`,
  `draft`, `cover?` (see `src/content.config.ts`).
- Deep dives include at least one Mermaid diagram and one table; code blocks are identical
  across languages, prose is adapted.
- Before publishing: `npm run prose`, `node scripts/blog-index.mjs`, `npm run build`,
  `npm test`.
