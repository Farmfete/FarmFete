import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { Photo } from "@/components/site/photo";
import { EnquiryForm } from "@/components/site/enquiry-form";
import { pageMetadata } from "@/components/site/meta";
import Link from "next/link";
import { itemHref, PageSections } from "@/components/site/sections";
import { t as label } from "@/lib/content/labels";

export const generateMetadata = () => pageMetadata("events");

// access: public-anon — siteData() runs as the anonymous role; the form posts to /api/enquiry.
export default async function Events() {
  const data = await siteData();
  const t = data.pages.events.text;
  return (
    <>
      <PageHero title={t.heading} intro={t.intro} />
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
        <ul className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {data.eventTypes.map((e) => (
            <li key={e.id}>
              <Link href={itemHref("events", e)} className="group block">
                <Photo img={e.image} seed={e.title} sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-[3/4] rounded-sm" />
                <h2 className="mt-4 text-2xl group-hover:underline group-hover:decoration-marigold group-hover:underline-offset-8">{e.title}</h2>
              </Link>
              {e.body ? <p className="mt-2 leading-relaxed text-ink/80">{e.body}</p> : null}
              <Link href={itemHref("events", e)} className="mt-3 inline-block underline decoration-marigold decoration-2 underline-offset-[6px]">{label(data.labels, "cta.event")}</Link>
            </li>
          ))}
        </ul>
      </div>
      <section id="enquire" aria-labelledby="enq-h" className="scroll-mt-6 bg-ink text-ivory">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.5fr]">
          <div>
            <h2 id="enq-h" className="text-4xl">{t.formHeading}</h2>
            <p className="measure mt-4 text-lg text-ivory/80">{t.formIntro}</p>
          </div>
          <EnquiryForm kind="event" tone="dark" eventTypes={data.eventTypes.map((e) => e.title)} submitLabel={label(data.labels, "cta.enquire")} />
        </div>
      </section>
      <PageSections sections={data.sections} page="events" />
    </>
  );
}
