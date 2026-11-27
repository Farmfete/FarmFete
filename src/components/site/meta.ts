import type { Metadata } from "next";
import { siteData } from "@/server/site/content";
import { pageDef } from "@/lib/content/pages";

/** SEO title/description for a content page, as set in Admin > Website Content. */
export async function pageMetadata(slug: string): Promise<Metadata> {
  const { pages } = await siteData();
  const p = pages[slug];
  return { title: { absolute: p.seoTitle }, description: p.seoDesc, alternates: { canonical: pageDef(slug)!.path } };
}
