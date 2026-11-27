import { siteData } from "@/server/site/content";
import { ogImage, OG_SIZE } from "@/components/site/og";

// access: public-anon — link-preview image for one home.
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "A home at FarmFete";

export default async function Og({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { units } = await siteData();
  const u = units.find((x) => x.slug === slug);
  return ogImage(u?.name ?? "FarmFete", u ? `Sleeps up to ${u.maxOccupancy}${u.bedrooms ? `, ${u.bedrooms} bedroom${u.bedrooms === 1 ? "" : "s"}` : ""}` : "");
}
