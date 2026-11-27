import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { PAGES } from "@/lib/content/pages";
import { siteData } from "@/server/site/content";

// access: public-anon — published pages and active homes only.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = env.siteUrl();
  const { units, pages } = await siteData();
  return [
    ...PAGES.filter((p) => pages[p.slug]?.published).map((p) => ({ url: `${base}${p.path}`, changeFrequency: p.slug === "home" ? ("daily" as const) : ("weekly" as const), priority: p.slug === "home" ? 1 : p.slug === "stay" ? 0.9 : 0.6 })),
    ...["/privacy", "/terms", "/refund-policy"].map((path) => ({ url: `${base}${path}`, changeFrequency: "yearly" as const, priority: 0.2 })),
    ...units.map((u) => ({ url: `${base}/stay/${u.slug}`, changeFrequency: "weekly" as const, priority: 0.8, images: u.photos.slice(0, 5).map((ph) => (ph.url.startsWith("http") ? ph.url : `${base}${ph.url}`)) })),
  ];
}
