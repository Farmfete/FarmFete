import { ItemDetail, itemMetadata, itemParams } from "@/components/site/item-detail";

export const generateStaticParams = () => itemParams("experiences");
export async function generateMetadata({ params }: PageProps<"/experiences/[slug]">) {
  return itemMetadata("experiences", (await params).slug);
}
export const instant = false;

// access: public-anon — siteData() runs as the anonymous role.
export default async function Page({ params }: PageProps<"/experiences/[slug]">) {
  return <ItemDetail list="experiences" slug={(await params).slug} />;
}
