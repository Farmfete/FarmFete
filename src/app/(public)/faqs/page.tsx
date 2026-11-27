import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { pageMetadata } from "@/components/site/meta";
import { PageSections } from "@/components/site/sections";

export const generateMetadata = () => pageMetadata("faqs");

// access: public-anon — published FAQs only (RLS).
export default async function Faqs() {
  const data = await siteData();
  const t = data.pages.faqs.text;
  const groups = new Map<string, typeof data.faqs>();
  for (const f of data.faqs) groups.set(f.category, [...(groups.get(f.category) ?? []), f]);
  const ld = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: data.faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })) };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <PageHero title={t.heading} intro={t.intro} />
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 sm:px-8 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Topics" className="hidden lg:block">
          <ul className="sticky top-6 space-y-2">{[...groups.keys()].map((g) => <li key={g}><a href={`#${g.toLowerCase().replace(/\W+/g, "-")}`} className="hover:underline">{g}</a></li>)}</ul>
        </nav>
        <div className="max-w-3xl space-y-14">
          {[...groups].map(([g, faqs]) => (
            <section key={g} id={g.toLowerCase().replace(/\W+/g, "-")} aria-labelledby={`g-${g}`} className="scroll-mt-6">
              <h2 id={`g-${g}`} className="text-3xl">{g}</h2>
              <div className="mt-6 divide-y divide-ink/15 border-y border-ink/15">
                {faqs.map((f) => (
                  <details key={f.id} className="group py-5">
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-6 text-lg [&::-webkit-details-marker]:hidden">{f.question}<span aria-hidden className="mt-0.5 text-xl text-marigold transition-transform group-open:rotate-45">+</span></summary>
                    <p className="measure mt-3 text-lg leading-relaxed text-ink/80">{f.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      <PageSections sections={data.sections} page="faqs" />
    </>
  );
}
