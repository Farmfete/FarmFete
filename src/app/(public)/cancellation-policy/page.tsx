import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { pageMetadata } from "@/components/site/meta";

export const generateMetadata = () => pageMetadata("cancellation-policy");
type Tier = { daysBefore: number; refundPercent: number };

// access: public-anon — only an APPROVED cancellation policy is visible (RLS). Until then, a holding note.
export default async function Cancellation() {
  const data = await siteData();
  const t = data.pages["cancellation-policy"].text;
  const c = data.cancellation;
  const tiers = ((c?.rules as { tiers?: Tier[] } | null)?.tiers ?? []).sort((a, b) => b.daysBefore - a.daysBefore);
  return (
    <>
      <PageHero title={t.heading} />
      <div className="mx-auto max-w-3xl px-5 py-16 sm:px-8">
        {c ? (
          <>
            <div className="prose-site text-lg">{c.body.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
            {tiers.length ? (
              <table className="mt-10 w-full text-left text-lg">
                <caption className="sr-only">Refund by days before arrival</caption>
                <thead className="text-sm text-ink/75"><tr><th scope="col" className="pb-2 font-normal">If you cancel</th><th scope="col" className="pb-2 text-right font-normal">Refund</th></tr></thead>
                <tbody className="divide-y divide-ink/15 border-y border-ink/15">
                  {tiers.map((x, i) => (
                    <tr key={x.daysBefore}>
                      <td className="py-3">{i === 0 ? `${x.daysBefore} or more days before arrival` : x.daysBefore === 0 ? `Less than ${tiers[i - 1].daysBefore} days before` : `${x.daysBefore} to ${tiers[i - 1].daysBefore - 1} days before`}</td>
                      <td className="py-3 text-right font-display text-2xl">{x.refundPercent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </>
        ) : <p className="text-xl leading-relaxed">{t.pending}</p>}
      </div>
    </>
  );
}
