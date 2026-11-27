import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { clock } from "@/components/site/links";
import { pageMetadata } from "@/components/site/meta";

export const generateMetadata = () => pageMetadata("house-rules");

// access: public-anon — only the owner's APPROVED house rules are visible (RLS).
export default async function HouseRules() {
  const data = await siteData();
  const t = data.pages["house-rules"].text;
  const rules = (data.houseRules?.body ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  return (
    <>
      <PageHero title={t.heading} intro={t.intro} />
      <div className="mx-auto max-w-3xl px-5 py-16 sm:px-8">
        <dl className="grid gap-6 border-b border-ink/15 pb-10 sm:grid-cols-2">
          <div><dt className="text-ink/75">Check-in</dt><dd className="font-display text-3xl">From {clock(data.property.checkInTime)}</dd></div>
          <div><dt className="text-ink/75">Check-out</dt><dd className="font-display text-3xl">By {clock(data.property.checkOutTime)}</dd></div>
        </dl>
        <ul className="mt-10 space-y-5">
          {rules.map((r) => <li key={r} className="flex gap-4 text-xl leading-relaxed"><span aria-hidden className="mt-3 size-2 shrink-0 rounded-full bg-marigold" />{r}</li>)}
        </ul>
        {data.houseRules ? <p className="mt-12 text-sm text-ink/75">Version {data.houseRules.version}, in effect from {new Date(data.houseRules.effectiveFrom).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.</p> : null}
      </div>
    </>
  );
}
