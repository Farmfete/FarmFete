import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { Photo } from "@/components/site/photo";
import { UnitFacts } from "@/components/site/unit-facts";
import { FromPrice, FromPriceSlot } from "@/components/site/live";
import { PageSections } from "@/components/site/sections";
import { t as label } from "@/lib/content/labels";

export async function generateMetadata(): Promise<Metadata> {
  const { pages } = await siteData();
  return { title: { absolute: pages.stay.seoTitle }, description: pages.stay.seoDesc, alternates: { canonical: "/stay" } };
}

// access: public-anon — siteData() runs as the anonymous role.
export default async function Stay() {
  const data = await siteData();
  const t = data.pages.stay.text;
  const units = [...data.units].sort((a, b) => (a.kind === "WHOLE_PROPERTY" ? 1 : 0) - (b.kind === "WHOLE_PROPERTY" ? 1 : 0));
  return (
    <>
      <PageHero title={t.heading} intro={t.intro} />
      <div className="mx-auto max-w-7xl space-y-24 px-5 py-20 sm:px-8 sm:py-24">
        {units.map((u, i) => (
          <article key={u.id} aria-labelledby={`u-${u.id}`} className="grid gap-10 lg:grid-cols-[1.3fr_1fr]">
            <div className={i % 2 ? "lg:order-2" : undefined}>
              <div className="grid grid-cols-3 gap-2">
                <Photo img={u.photos[0]} seed={u.name} motif={u.kind === "WHOLE_PROPERTY" ? "trees" : "home"} sizes="(min-width: 1024px) 55vw, 100vw" className="col-span-3 aspect-[16/10] rounded-sm" />
                {[1, 2, 3].map((n) => <Photo key={n} img={u.photos[n]} seed={`${u.name}-${n}`} sizes="(min-width: 1024px) 18vw, 33vw" className="aspect-square rounded-sm" />)}
              </div>
            </div>
            <div className="lg:pt-4">
              <h2 id={`u-${u.id}`} className="text-4xl">{u.name}</h2>
              {u.bhkLabel ? <p className="mt-1 text-ink/70">{u.bhkLabel} · sleeps up to {u.maxOccupancy}</p> : null}
              {u.priceLabel ? <span className="mt-2 block text-xl">{u.priceLabel}</span> : <Suspense fallback={<FromPriceSlot className="mt-2 block text-xl" />}><FromPrice unitId={u.id} className="mt-2 block text-xl" /></Suspense>}
              {u.headline || u.shortDesc ? <p className="sub measure mt-4 text-lg leading-relaxed text-ink/80">{u.headline || u.shortDesc}</p> : null}
              <div className="mt-8"><UnitFacts u={u} /></div>
              <div className="mt-8 flex flex-wrap gap-4">
                <Link href={`/stay/${u.slug}`} className="btn btn-main">{label(data.labels, "cta.seeHome", { name: u.name })}</Link>
                <Link href="/#nights" className="btn btn-outline">{label(data.labels, "cta.checkDates")}</Link>
              </div>
            </div>
          </article>
        ))}
        <p className="measure text-ink/70">{t.priceNote}</p>
      </div>
      <PageSections sections={data.sections} page="stay" />
    </>
  );
}
