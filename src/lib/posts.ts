import { getCollection, type CollectionEntry } from "astro:content";
import type { Lang } from "@/i18n/ui";

export type Post = CollectionEntry<"blog">;

/** Drafts are visible in dev, or when explicitly enabled for QA builds. */
export const SHOW_DRAFTS =
  import.meta.env.DEV || import.meta.env.PUBLIC_SHOW_DRAFTS === "true";

/**
 * Scheduled publishing: a post with a future pubDate stays hidden until its
 * date arrives. The daily deploy workflow rebuilds the site, so no manual
 * step is needed on the day.
 */
export function isPublished(data: Post["data"], now = Date.now()): boolean {
  return SHOW_DRAFTS || (!data.draft && data.pubDate.valueOf() <= now);
}

export async function getPosts(lang: Lang): Promise<Post[]> {
  const now = Date.now();
  return (
    await getCollection(
      "blog",
      ({ data }) => data.lang === lang && isPublished(data, now),
    )
  ).sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export function readingTime(body: string): number {
  const words = body.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

export function formatDate(date: Date, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function relatedPosts(posts: Post[], current: Post, limit = 3): Post[] {
  const tags = new Set(current.data.tags);
  return posts
    .filter((p) => p.id !== current.id)
    .map((p) => ({ p, score: p.data.tags.filter((t) => tags.has(t)).length }))
    .sort((a, b) => b.score - a.score)
    .filter((x) => x.score > 0)
    .slice(0, limit)
    .map((x) => x.p);
}
