import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { siteData, type SiteItem } from "@/server/site/content";
import { t as label } from "@/lib/content/labels";
import { PageHero } from "./site-header";
import { Photo } from "./photo";
import { inr } from "./links";
import { PageSections, Paras } from "./sections";

const PRICE_TYPE: Record<string, string> = { PER_BOOKING: "per booking", PER_PERSON: "per person", PER_NIGHT: "per night" };
type List = "experiences" | "events";
const pick = (data: Awaited<ReturnType<typeof siteData>>, list: List) => (list === "experiences" ? data.experiences : data.eventTypes);

export async function itemParams(list: List) {
  const slugs = pick(await siteData(), list).filter((i) => i.slug).map((i) => ({ slug: i.slug! }));
  return slugs.length ? slugs : [{ slug: "none" }]; // at least one, for the build; it 404s
}

export async function itemMetadata(list: List, slug: string): Promise<Metadata> {
  const data = await siteData();
  const i = pick(data, list).find((x) => x.slug === slug);
  if (!i) return {};
  return { title: i.title, description: (i.body ?? i.longBody ?? "").slice(0, 160) || undefined, alternates: { canonical: `/${list}/${slug}` } };
}

/** An experience's or event's own page: its text, price (from the add-on), photos and owner sections. */
export async function ItemDetail({ list, slug }: { list: List; slug: string }) {
  const data = await siteData();
  const i: SiteItem | undefined = pick(data, list).find((x) => x.slug === slug);
  if (!i) notFound();
  const photos = [i.image, ...i.gallery].filter((p): p is NonNullable<typeof p> => !!p);
  return (
    <>
      <PageHero title={i.title} intro={i.body ?? undefined}>
        {i.addOn ? <p className="mt-4 text-xl">{inr(i.addOn.pricePaise)} {PRICE_TYPE[i.addOn.priceType]}, before GST</p> : null}
      </PageHero>
      <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(photos.length ? photos : [null, null, null]).slice(0, 12).map((p, n) => (
            <Photo key={n} img={p} seed={`${i.title}-${n}`} sizes={n === 0 ? "(min-width: 640px) 50vw, 100vw" : "(min-width: 640px) 25vw, 50vw"} priority={n === 0}
              className={n === 0 ? "col-span-2 row-span-2 aspect-square rounded-sm" : "aspect-square rounded-sm"} />
          ))}
        </div>
        <div className="mt-14 grid gap-12 lg:grid-cols-[1.4fr_1fr]">
          <Paras text={i.longBody} className="measure text-lg" />
          <aside className="h-fit rounded-sm bg-field p-7 text-ivory">
            {list === "events" ? (
              <Link href="/events#enquire" className="btn btn-light block py-3">{label(data.labels, "cta.eventsEnquire")}</Link>
            ) : (
              <Link href="/#nights" className="btn btn-light block py-3">{label(data.labels, "cta.heroPrimary")}</Link>
            )}
            <Link href={`/${list}`} className="mt-3 block text-center text-ivory/85 underline underline-offset-4">All {list}</Link>
          </aside>
        </div>
      </div>
      <PageSections sections={data.sections} page={`${list === "experiences" ? "experience" : "event"}:${slug}`} />
    </>
  );
}
