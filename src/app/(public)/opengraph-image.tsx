import { siteData } from "@/server/site/content";
import { ogImage, OG_SIZE } from "@/components/site/og";

// access: public-anon — link-preview image from published content.
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "FarmFete farmstay";

export default async function Og() {
  const { pages } = await siteData();
  return ogImage(pages.home.text.heroHeading, pages.home.text.heroSub);
}
