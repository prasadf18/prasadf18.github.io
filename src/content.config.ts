import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const blog = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    category: z.enum(["technical", "personal"]).default("technical"),
    description: z.string().optional(),
    tags: z.array(z.string()).default([]),
    backdrop: z.string().optional(),
  }),
});

export const collections = { blog };
