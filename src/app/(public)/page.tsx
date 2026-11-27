import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { siteData } from "@/server/site/content";
import { env } from "@/lib/env";
import { Photo } from "@/components/site/photo";
import { Plate } from "@/components/site/plate";
import { FromPrice, FromPriceSlot, LiveNights, NightsFallback, fromPrices } from "@/components/site/live";
import { LodgingJsonLd } from "@/components/site/json-ld";
import { inr } from "@/components/site/links";
import { cn } from "@/lib/utils";
import { t as label } from "@/lib/content/labels";
import { itemHref, PageSections } from "@/components/site/sections";

export async function generateMetadata(): Promise<Metadata> {
  const { pages } = await siteData();
  return { title: { absolute: pages.home.seoTitle }, description: pages.home.seoDesc, alternates: { canonical: "/" } };
}

const PRICE_TYPE: Record<string, string> = { PER_BOOKING: "per booking", PER_PERSON: "per person", PER_NIGHT: "per night" };

// access: public-anon — siteData() runs as the anonymous role; live prices via the public availability module.
export default async function Home() {
  const data = await siteData();
  const t = data.pages.home.text;
  const whole = data.units.find((u) => u.kind === "WHOLE_PROPERTY");
  const homes = data.units.filter((u) => u.kind !== "WHOLE_PROPERTY");
  const [lead, ...rest] = data.reviews.filter((r) => r.text.length > 0);
  const featuredFaqs = data.faqs.filter((f) => f.isFeatured).slice(0, 4);
  const p = data.property;
  const s = data.settings;
  const L = (k: string, v?: Record<string, string | number>) => label(data.labels, k, v);

  return (
    <>
      <Suspense fallback={<LodgingJsonLd data={data} url={env.siteUrl()} fromPaise={null} />}>
        <JsonLdWithPrice />
      </Suspense>

      {/* hero: the farm itself, full bleed */}
      <section className="relative isolate flex min-h-[min(88svh,52rem)] items-end overflow-hidden bg-canopy text-ivory">
        {s.heroVideoUrl ? (
          <video className="absolute inset-0 -z-20 size-full object-cover" src={s.heroVideoUrl} poster={s.hero?.url} autoPlay muted loop playsInline preload="none" aria-hidden />
        ) : (
          <HeroPlate img={s.hero} />
        )}
        {/* darkening chosen by the Owner (Website → Settings → Hero) so the headline reads on any photo */}
        <div className="absolute inset-0 -z-10 bg-black" style={{ opacity: Math.min(0.8, Math.max(0, s.heroOverlay / 100)) }} aria-hidden />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/50 via-transparent to-transparent" aria-hidden />
        <div className="mx-auto w-full max-w-7xl px-5 pb-14 pt-40 sm:px-8 sm:pb-20">
          <h1 className="max-w-[17ch] text-[2.6rem] leading-[1.02] sm:text-6xl lg:text-[5.25rem]">{t.heroHeading}</h1>
          <p className="sub mt-5 max-w-xl text-lg text-ivory/85 sm:text-xl">{t.heroSub}</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <a href="#nights" className="btn btn-light px-6 py-3">{L("cta.heroPrimary")}</a>
            <Link href="/stay" className="underline decoration-ivory/40 underline-offset-[6px] hover:decoration-marigold">{L("cta.heroSecondary")}</Link>
            {data.rating ? <Link href="/reviews" className="text-sm text-ivory/75 hover:text-ivory">{data.rating.average.toFixed(1)} out of 5 from {data.rating.count} guest reviews</Link> : null}
          </div>
        </div>
      </section>

      <Suspense fallback={<NightsFallback heading={t.nightsHeading} hint={t.nightsHint} labels={data.labels} />}>
        <LiveNights heading={t.nightsHeading} hint={t.nightsHint} labels={data.labels} />
      </Suspense>

      {/* the homes */}
      <section aria-labelledby="homes-h" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28">
        <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:items-end">
          <h2 id="homes-h" className="text-4xl leading-tight sm:text-5xl">{t.stayHeading}</h2>
          <p className="sub measure text-lg leading-relaxed text-ink/80">{t.stayIntro}</p>
        </div>
        {whole ? (
          <Link href={`/stay/${whole.slug}`} className="group mt-12 grid gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-end">
            <Photo img={whole.photos[0]} seed={whole.name} motif="trees" sizes="(min-width: 1024px) 60vw, 100vw" className="aspect-[16/10] rounded-sm" />
            <div className="pb-2">
              <h3 className="text-3xl group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-8">{whole.name}</h3>
              <p className="mt-2 text-ink/75">{whole.headline || `${whole.children.join(", ")}, together. Sleeps up to ${whole.maxOccupancy}.`}</p>
              {whole.priceLabel ? <span className="mt-3 block text-lg">{whole.priceLabel}</span> : <Suspense fallback={<FromPriceSlot className="mt-3 block text-lg" />}><FromPrice unitId={whole.id} className="mt-3 block text-lg" /></Suspense>}
            </div>
          </Link>
        ) : null}
        <ul className="mt-16 grid gap-10 sm:grid-cols-3 sm:gap-6">
          {homes.map((u, i) => (
            <li key={u.id} className={cn(i === 1 && "sm:mt-16", i === 2 && "sm:mt-8")}>
              <Link href={`/stay/${u.slug}`} className="group block">
                <Photo img={u.photos[0]} seed={u.name} motif="home" sizes="(min-width: 640px) 33vw, 100vw" className="aspect-[4/5] rounded-sm" />
                <h3 className="mt-4 text-2xl group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-8">{u.name}</h3>
                <p className="text-ink/70">{u.bhkLabel ? `${u.bhkLabel} · ` : `${u.bedrooms} bedroom${u.bedrooms === 1 ? "" : "s"}, `}sleeps up to {u.maxOccupancy}</p>
                {u.headline ? <p className="text-ink/70">{u.headline}</p> : null}
                {u.priceLabel ? <span className="mt-1 block">{u.priceLabel}</span> : <Suspense fallback={<FromPriceSlot className="mt-1 block" />}><FromPrice unitId={u.id} className="mt-1 block" /></Suspense>}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* why people come: quiet list */}
      {data.highlights.length ? (
        <section aria-label="Highlights" className="border-y border-ink/10 bg-[#eef0e3]">
          <dl className="mx-auto grid max-w-7xl gap-x-10 gap-y-8 px-5 py-16 sm:grid-cols-2 sm:px-8 lg:grid-cols-5">
            {data.highlights.map((h) => (
              <div key={h.id}>
                <dt className="font-display text-xl">{h.title}</dt>
                {h.body ? <dd className="mt-2 leading-relaxed text-ink/75">{h.body}</dd> : null}
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {/* experiences */}
      {data.experiences.length ? (
        <section aria-labelledby="exp-h" className="bg-field py-20 text-ivory sm:py-24">
          <div className="mx-auto flex max-w-7xl items-end justify-between gap-6 px-5 sm:px-8">
            <h2 id="exp-h" className="text-4xl sm:text-5xl">{t.experiencesHeading}</h2>
            <Link href="/experiences" className="shrink-0 underline decoration-ivory/40 underline-offset-[6px] hover:decoration-marigold">All experiences</Link>
          </div>
          <ul className="nights mt-10 flex gap-5 overflow-x-auto px-5 pb-4 sm:px-8 lg:mx-auto lg:max-w-7xl">
            {data.experiences.map((e) => (
              <li key={e.id} className="w-[16rem] shrink-0 sm:w-[18rem]">
                <Link href={itemHref("experiences", e)} className="group block">
                  <Photo img={e.image} seed={e.title} sizes="18rem" className="aspect-[4/5] rounded-sm" />
                  <h3 className="mt-4 text-2xl group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-8">{e.title}</h3>
                  {e.addOn ? <p className="mt-1 text-ivory/80">{inr(e.addOn.pricePaise)} {PRICE_TYPE[e.addOn.priceType]}</p> : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* reviews */}
      {lead ? (
        <section aria-labelledby="rev-h" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28">
          <h2 id="rev-h" className="text-4xl sm:text-5xl">{t.reviewsHeading}</h2>
          <div className="mt-10 grid gap-12 lg:grid-cols-[1.5fr_1fr]">
            <figure>
              <blockquote className="font-display text-3xl leading-snug sm:text-[2.6rem] sm:leading-[1.15]">“{lead.text}”</blockquote>
              <figcaption className="mt-5 text-ink/70">{lead.author}, {"★".repeat(lead.rating)}<span className="sr-only">{lead.rating} out of 5</span></figcaption>
            </figure>
            <ul className="space-y-8 lg:border-l lg:border-ink/15 lg:pl-10">
              {rest.slice(0, 3).map((r) => (
                <li key={r.id}>
                  <p className="text-lg leading-relaxed">“{r.text}”</p>
                  <p className="mt-2 text-sm text-ink/75">{r.author}, {r.rating} out of 5</p>
                </li>
              ))}
              <li><Link href="/reviews" className="underline decoration-marigold decoration-2 underline-offset-[6px]">Read all {data.reviews.length} reviews</Link></li>
            </ul>
          </div>
        </section>
      ) : null}

      {/* Instagram strip */}
      {data.instagram.length ? (
        <section aria-labelledby="ig-h">
          <div className="mx-auto flex max-w-7xl items-end justify-between gap-6 px-5 pb-6 sm:px-8">
            <h2 id="ig-h" className="text-3xl">{t.instagramHeading}</h2>
            {s.instagramHandle ? <a href={`https://instagram.com/${s.instagramHandle}`} className="underline decoration-marigold decoration-2 underline-offset-[6px]">@{s.instagramHandle} on Instagram</a> : null}
          </div>
          <ul className="grid grid-cols-3 sm:grid-cols-6">
            {data.instagram.slice(0, 6).map((ig) => (
              <li key={ig.id}>
                <a href={ig.linkUrl ?? (s.instagramHandle ? `https://instagram.com/${s.instagramHandle}` : "#")} className="block">
                  <Photo img={ig.image} seed={`ig-${ig.title}`} sizes="(min-width: 640px) 17vw, 33vw" className="aspect-square" />
                  <span className="sr-only">{ig.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* FAQ teaser + location */}
      <section className="mx-auto grid max-w-7xl gap-16 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-2">
        {featuredFaqs.length ? (
          <div>
            <h2 className="text-4xl">{t.faqHeading}</h2>
            <div className="mt-8 divide-y divide-ink/15 border-y border-ink/15">
              {featuredFaqs.map((f) => (
                <details key={f.id} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-lg [&::-webkit-details-marker]:hidden">
                    {f.question}<span aria-hidden className="mt-1 text-marigold transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 leading-relaxed text-ink/80">{f.answer}</p>
                </details>
              ))}
            </div>
            <Link href="/faqs" className="mt-6 inline-block underline decoration-marigold decoration-2 underline-offset-[6px]">All questions</Link>
          </div>
        ) : null}
        <div>
          <h2 className="text-4xl">{t.locationHeading}</h2>
          {s.nearestCity && s.distanceKm ? (
            <p className="mt-6 font-display text-3xl leading-snug">{s.distanceKm} km from {s.nearestCity}{s.driveTime ? `, ${s.driveTime} by road` : ""}.</p>
          ) : null}
          <div className="mt-6 overflow-hidden rounded-sm">
            {p.latitude && p.longitude ? (
              <iframe title={`Map showing ${p.name}`} loading="lazy" className="aspect-[4/3] w-full border-0" src={`https://www.openstreetmap.org/export/embed.html?bbox=${p.longitude - 0.06},${p.latitude - 0.04},${p.longitude + 0.06},${p.latitude + 0.04}&layer=mapnik&marker=${p.latitude},${p.longitude}`} />
            ) : (
              <Plate seed="map-farm" motif="trees" time="day" className="aspect-[4/3] w-full" label="Illustration of the farm" />
            )}
          </div>
          <Link href="/location" className="mt-6 inline-block underline decoration-marigold decoration-2 underline-offset-[6px]">Directions and how to reach</Link>
        </div>
      </section>
      <PageSections sections={data.sections} page="home" />
    </>
  );
}

/** Uploaded hero photo, or a dusk landscape plate (no motif, so the headline sits on open hills). */
function HeroPlate({ img }: { img: Parameters<typeof Photo>[0]["img"] }) {
  return img ? <Photo img={img} seed="hero" sizes="100vw" priority className="absolute inset-0 -z-20" /> : <Plate seed="hero-farm-dusk" time="dusk" motif="trees" className="absolute inset-0 -z-20 size-full" label="Illustration of hills at dusk" />;
}

async function JsonLdWithPrice() {
  const [data, prices] = [await siteData(), await fromPrices()];
  const values = Object.values(prices);
  return <LodgingJsonLd data={data} url={env.siteUrl()} fromPaise={values.length ? Math.min(...values) : null} />;
}
