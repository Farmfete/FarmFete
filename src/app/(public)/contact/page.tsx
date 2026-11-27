import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { EnquiryForm } from "@/components/site/enquiry-form";
import { whatsappHref } from "@/components/site/links";
import { pageMetadata } from "@/components/site/meta";
import { PageSections } from "@/components/site/sections";

export const generateMetadata = () => pageMetadata("contact");

// access: public-anon — siteData() runs as the anonymous role; the form posts to /api/enquiry.
export default async function Contact() {
  const data = await siteData();
  const t = data.pages.contact.text;
  const p = data.property;
  const s = data.settings;
  const phone = !p.phone.includes("0000000000") ? p.phone : null;
  const email = !p.email.endsWith(".test") ? p.email : null;
  return (
    <>
      <PageHero title={t.heading} intro={t.intro}>
        <div className="mt-8 flex flex-wrap gap-3">
          {s.whatsappE164 ? <a href={whatsappHref(s.whatsappE164, s.whatsappMessage)} className="btn btn-light">Message us on WhatsApp</a> : null}
          {phone ? <a href={`tel:${phone}`} className="btn btn-on-brand">Call {phone}</a> : null}
          {email ? <a href={`mailto:${email}`} className="btn btn-on-brand">{email}</a> : null}
        </div>
        {t.hours ? <p className="mt-4 text-ivory/75">{t.hours}</p> : null}
      </PageHero>
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[1fr_1.5fr]">
        <h2 className="text-3xl">Leave your details</h2>
        <EnquiryForm kind="general" submitLabel="Send message" />
      </div>
      <PageSections sections={data.sections} page="contact" />
    </>
  );
}
