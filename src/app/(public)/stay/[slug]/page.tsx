import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { Photo } from "@/components/site/photo";
import { UnitFacts } from "@/components/site/unit-facts";
import { FromPrice, FromPriceSlot, fromPrices } from "@/components/site/live";
import { TrackOnMount } from "@/components/site/analytics";
import { PageSections } from "@/components/site/sections";
import { t as label } from "@/lib/content/labels";

export async function generateStaticParams() {
  const { units } = await siteData();
  return units.map((u) => ({ slug: u.slug }));
}

export async function generateMetadata({ params }: PageProps<"/stay/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const { units, property } = await siteData();
  const u = units.find((x) => x.slug === slug);
  if (!u) return {};
  return {
    title: `${u.name}: sleeps ${u.maxOccupancy}`,
    description: u.shortDesc ?? `${u.name} at ${property.name}: sleeping arrangement, amenities and nightly price.`,
    alternates: { canonical: `/stay/${u.slug}` },
  };
}

/** Every home is prerendered from generateStaticParams, so blocking on params costs nothing and avoids a streamed body that shifts the page. */
export const instant = false;

// access: public-anon — siteData() runs as the anonymous role.
export default async function UnitPage({ params }: PageProps<"/stay/[slug]">) {
  const { slug } = await params;
  const data = await siteData();
  const u = data.units.find((x) => x.slug === slug);
  if (!u) notFound();
  const photos = u.photos.length ? u.photos : [];
  return (
    <>
      <PageHero title={u.name} intro={u.headline || u.shortDesc || undefined}>
        {u.bhkLabel ? <p className="mt-4 text-lg text-ivory/85">{u.bhkLabel} · sleeps up to {u.maxOccupancy}</p> : null}
        {u.priceLabel ? <p className="mt-4 block text-xl text-ivory">{u.priceLabel}</p> : <Suspense fallback={<FromPriceSlot className="mt-4 block text-xl text-ivory" />}><FromPrice unitId={u.id} className="mt-4 block text-xl text-ivory" /></Suspense>}
      </PageHero>
      <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(photos.length ? photos : [null, null, null, null, null]).slice(0, 9).map((p, i) => (
            <Photo key={i} img={p} seed={`${u.name}-${i}`} sizes={i === 0 ? "(min-width: 640px) 50vw, 100vw" : "(min-width: 640px) 25vw, 50vw"} priority={i === 0}
              className={i === 0 ? "col-span-2 row-span-2 aspect-square rounded-sm" : "aspect-square rounded-sm"} />
          ))}
        </div>
        {!photos.length ? <p className="mt-3 text-sm text-ink/75">Photos of {u.name} are coming soon.</p> : null}
        <div className="mt-14 grid gap-12 lg:grid-cols-[1.4fr_1fr]">
          <div>
            {u.description ? <div className="prose-site measure text-lg">{u.description.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}</div> : null}
            {u.rooms.length ? (
              <section aria-labelledby="rooms-h" className="mt-12">
                <h2 id="rooms-h" className="text-3xl">The rooms</h2>
                <ul className="mt-6 divide-y divide-ink/10 border-y border-ink/10">
                  {u.rooms.map((r, i) => (
                    <li key={i} className="grid gap-1 py-5 sm:grid-cols-[1fr_1.4fr] sm:gap-6">
                      <div><p className="font-display text-xl">{r.name}</p>{r.beds ? <p className="text-ink/75">{r.beds}</p> : null}{r.bathroom ? <p className="text-sm text-ink/65">Bathroom: {r.bathroom}</p> : null}</div>
                      {r.description ? <p className="text-ink/80">{r.description}</p> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <div className="mt-10"><UnitFacts u={u} /></div>
          </div>
          <aside className="h-fit rounded-sm bg-field p-7 text-ivory lg:sticky lg:top-6">
            <p className="font-display text-2xl">Stay in {u.name}</p>
            <p className="mt-2 text-ivory/80">Pick your nights on the calendar to see the exact price for your group.</p>
            <Link href={`/book?unit=${u.id}`} className="btn btn-light mt-6 block py-3">{label(data.labels, "cta.bookHome", { name: u.name })}</Link>
            <Link href="/contact" className="mt-3 block text-center text-ivory/85 underline underline-offset-4">Ask us a question</Link>
          </aside>
        </div>
      </div>
      <PageSections sections={data.sections} page={`unit:${u.slug}`} />
      <Suspense fallback={null}><ViewItem unitId={u.id} name={u.name} /></Suspense>
    </>
  );
}

async function ViewItem({ unitId, name }: { unitId: string; name: string }) {
  const price = (await fromPrices())[unitId];
  return <TrackOnMount event="view_item" params={{ currency: "INR", value: price ? Math.round(price / 100) : undefined, items: [{ item_id: unitId, item_name: name, price: price ? Math.round(price / 100) : undefined }] }} />;
}
