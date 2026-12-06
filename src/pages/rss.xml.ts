import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { SITE } from "@/config/site";
import { getPosts } from "@/lib/posts";

export async function GET(context: APIContext) {
  const posts = await getPosts("en");
  return rss({
    title: `${SITE.name} — Engineering notes`,
    description: "Software architecture, distributed systems and the JVM ecosystem.",
    site: context.site ?? SITE.url,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      link: `/blog/${post.id.replace(/^en\//, "")}/`,
      categories: post.data.tags,
    })),
    customData: "<language>en-us</language>",
  });
}
