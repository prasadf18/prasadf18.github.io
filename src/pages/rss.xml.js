import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import { excerptOf, slugOf } from "../lib/posts";

// Only technical posts. Personal posts live in the private vault.
export async function GET(context) {
  const posts = (await getCollection("blog"))
    .filter((p) => p.data.category === "technical")
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());

  return rss({
    title: "Prasad Firame",
    description: "Notes on Postgres, backend systems and AI agents.",
    site: context.site,
    items: posts.map((post) => ({
      title: post.data.title,
      pubDate: post.data.date,
      description: excerptOf(post, 200),
      link: `/blog/${slugOf(post)}/`,
      categories: post.data.tags,
    })),
    customData: "<language>en</language>",
  });
}
