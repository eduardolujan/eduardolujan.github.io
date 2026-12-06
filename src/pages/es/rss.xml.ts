import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { SITE } from "@/config/site";
import { getPosts } from "@/lib/posts";

export async function GET(context: APIContext) {
  const posts = await getPosts("es");
  return rss({
    title: `${SITE.name} — Notas de ingeniería`,
    description: "Arquitectura de software, sistemas distribuidos y el ecosistema JVM.",
    site: context.site ?? SITE.url,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      link: `/es/blog/${post.id.replace(/^es\//, "")}/`,
      categories: post.data.tags,
    })),
    customData: "<language>es-es</language>",
  });
}
