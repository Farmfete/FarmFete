import { ItemDetail, itemMetadata, itemParams } from "@/components/site/item-detail";

export const generateStaticParams = () => itemParams("events");
export async function generateMetadata({ params }: PageProps<"/events/[slug]">) {
  return itemMetadata("events", (await params).slug);
}
export const instant = false;

// access: public-anon — siteData() runs as the anonymous role.
export default async function Page({ params }: PageProps<"/events/[slug]">) {
  return <ItemDetail list="events" slug={(await params).slug} />;
}
