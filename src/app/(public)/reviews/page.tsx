import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { pageMetadata } from "@/components/site/meta";
import { PageSections } from "@/components/site/sections";

export const generateMetadata = () => pageMetadata("reviews");
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// access: public-anon — only reviews the owner published with the guest's consent (RLS).
export default async function Reviews() {
  const data = await siteData();
  const t = data.pages.reviews.text;
  return (
    <>
      <PageHero title={t.heading} intro={t.intro}>
        {data.rating ? <p className="mt-6 font-display text-3xl text-ivory">{data.rating.average.toFixed(1)} out of 5, from {data.rating.count} review{data.rating.count === 1 ? "" : "s"}</p> : null}
      </PageHero>
      <div className="mx-auto max-w-4xl px-5 py-16 sm:px-8">
        {data.reviews.length ? (
          <ul className="divide-y divide-ink/15">
            {data.reviews.map((r) => (
              <li key={r.id} className="py-8">
                <p className="text-marigold" aria-hidden>{"★".repeat(r.rating)}<span className="text-ink/20">{"★".repeat(5 - r.rating)}</span></p>
                <p className="sr-only">{r.rating} out of 5</p>
                {r.text ? <p className="mt-3 font-display text-2xl leading-snug">“{r.text}”</p> : null}
                <p className="mt-3 text-ink/75">{r.author}{r.publishedAt ? `, ${MONTH.format(new Date(r.publishedAt))}` : ""}</p>
                {r.response ? <p className="mt-4 border-l-2 border-marigold pl-4 text-ink/80"><span className="font-medium">Our reply:</span> {r.response}</p> : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-lg text-ink/75">No published reviews yet.</p>}
      </div>
      <PageSections sections={data.sections} page="reviews" />
    </>
  );
}
