import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteData } from "@/server/site/content";
import { publicMealPlans } from "@/server/availability/public";
import { PageHero } from "@/components/site/site-header";
import { Photo } from "@/components/site/photo";
import { inr } from "@/components/site/links";
import { pageMetadata } from "@/components/site/meta";
import { itemHref, PageSections } from "@/components/site/sections";
import { t as label } from "@/lib/content/labels";

export const generateMetadata = () => pageMetadata("experiences");
const PRICE_TYPE: Record<string, string> = { PER_BOOKING: "per booking", PER_PERSON: "per person", PER_NIGHT: "per night" };
const MEAL: Record<string, string> = { BREAKFAST: "breakfast", LUNCH: "lunch", SNACKS: "evening snacks", DINNER: "dinner" };

// access: public-anon — siteData() runs as the anonymous role; meal prices via the public module.
export default async function Experiences() {
  const data = await siteData();
  const t = data.pages.experiences.text;
  return (
    <>
      <PageHero title={t.heading} intro={t.intro} />
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
        <ul className="grid gap-x-8 gap-y-16 sm:grid-cols-2">
          {data.experiences.map((e, i) => (
            <li key={e.id} className={i % 2 ? "sm:mt-20" : undefined}>
              <Link href={itemHref("experiences", e)} className="group block">
                <Photo img={e.image} seed={e.title} sizes="(min-width: 640px) 50vw, 100vw" className="aspect-[4/3] rounded-sm" />
                <h2 className="mt-5 text-3xl group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-8">{e.title}</h2>
              </Link>
              {e.addOn ? <p className="mt-1 text-lg">{inr(e.addOn.pricePaise)} {PRICE_TYPE[e.addOn.priceType]}, before GST</p> : null}
              {e.body ? <p className="measure mt-3 text-lg leading-relaxed text-ink/80">{e.body}</p> : null}
              <Link href={itemHref("experiences", e)} className="btn btn-outline mt-5 px-4 py-2">{label(data.labels, "cta.experience")}</Link>
            </li>
          ))}
        </ul>
      </div>
      <section id="meals" aria-labelledby="meals-h" className="scroll-mt-6 bg-field text-ivory">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.3fr]">
          <div>
            <h2 id="meals-h" className="text-4xl">{t.mealsHeading}</h2>
            <p className="measure mt-4 text-lg leading-relaxed text-ivory/85">{t.mealsIntro}</p>
          </div>
          <Suspense fallback={<div className="h-48" />}><MealTable /></Suspense>
        </div>
      </section>
      <PageSections sections={data.sections} page="experiences" />
    </>
  );
}

async function MealTable() {
  await connection();
  const plans = (await publicMealPlans()).filter((p) => p.meals.length);
  if (!plans.length) return null;
  return (
    <table className="w-full text-left">
      <caption className="sr-only">Meal plans and prices per person per night</caption>
      <thead className="text-sm text-ivory/70"><tr><th scope="col" className="pb-3 font-normal">Plan</th><th scope="col" className="pb-3 text-right font-normal">Adult</th><th scope="col" className="pb-3 text-right font-normal">Child 5–9</th></tr></thead>
      <tbody className="divide-y divide-ivory/15 border-y border-ivory/15">
        {plans.map((p) => (
          <tr key={p.code}>
            <th scope="row" className="py-4 font-normal"><span className="font-display text-xl">{p.name}</span><span className="block text-sm text-ivory/70">{p.meals.map((m) => MEAL[m] ?? m).join(", ")}</span></th>
            <td className="py-4 text-right tabular-nums">{inr(p.adultPricePaise)}</td>
            <td className="py-4 text-right tabular-nums">{inr(p.childPricePaise)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
