import Link from "next/link";
import { siteData } from "@/server/site/content";
import { GALLERY_AREAS, GALLERY_SEASONS } from "@/lib/content/pages";
import { PageHero } from "@/components/site/site-header";
import { Plate } from "@/components/site/plate";
import { GalleryGrid } from "@/components/site/gallery-grid";
import { pageMetadata } from "@/components/site/meta";
import { PageSections } from "@/components/site/sections";

export const generateMetadata = () => pageMetadata("gallery");

// access: public-anon — siteData() runs as the anonymous role (non-private photos only).
export default async function Gallery() {
  const data = await siteData();
  const t = data.pages.gallery.text;
  const areas = [...new Set([...GALLERY_AREAS, ...data.gallery.map((g) => g.area).filter((a): a is string => !!a)])].filter((a) => data.gallery.some((g) => g.area === a));
  const seasons = GALLERY_SEASONS.filter((s) => data.gallery.some((g) => g.season === s));
  return (
    <>
      <PageHero title={t.heading} intro={data.gallery.length ? t.intro : undefined} />
      <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
        {data.gallery.length ? (
          <GalleryGrid images={data.gallery} areas={areas} seasons={[...seasons]} />
        ) : (
          <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-center">
            <Plate seed="gallery-empty" motif="trees" time="day" className="aspect-[4/3] w-full rounded-sm" label="Illustration of the farm" />
            <div>
              <p className="font-display text-3xl">Photos are on their way.</p>
              <p className="mt-3 text-lg text-ink/75">In the meantime, see the <Link href="/stay" className="underline decoration-marigold decoration-2 underline-offset-4">homes</Link> or message us for recent pictures.</p>
            </div>
          </div>
        )}
      </div>
      <PageSections sections={data.sections} page="gallery" />
    </>
  );
}
