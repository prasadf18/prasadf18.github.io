import type { CollectionEntry } from "astro:content";

type Post = CollectionEntry<"blog">;

export const slugOf = (post: Post) => post.id.replace(".md", "");

export const tagSlug = (tag: string) =>
  tag.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Plain text of the markdown body, without code, html, links syntax or headings.
const plainText = (body = "") =>
  body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s.*$/gm, " ")
    .replace(/[`*_>|]/g, "");

export const readingMinutes = (post: Post) => {
  const words = plainText(post.body).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
};

// The description from frontmatter, or the first real paragraph of the post.
export const excerptOf = (post: Post, max = 170) => {
  if (post.data.description) return post.data.description;
  const para =
    (post.body ?? "")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith("#") && !p.startsWith("<") && !p.startsWith("```") && !p.startsWith("|")) ?? "";
  const text = plainText(para).replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return text.slice(0, text.lastIndexOf(" ", max)).replace(/[,.;:]$/, "") + "…";
};

export const formatDate = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
