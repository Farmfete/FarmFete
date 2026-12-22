import Link from "next/link"; import { notFound } from "next/navigation"; import type { Metadata } from "next";
import { Site } from "@/components/site"; import { Pic } from "@/components/brand"; import { HOMES, HOME_NAME, type Home } from "@/lib/config"; import { getConfig, getContent, getPhotos } from "@/lib/settings"; import { rs } from "@/lib/money";
export const dynamic = "force-dynamic";
type P = { params: Promise<{ home: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const h = (await params).home as Home; return HOMES.includes(h) ? { title: HOME_NAME[h] } : {}; }
export default async function Page({ params }: P) {
  const h = (await params).home as Home; if (!HOMES.includes(h)) notFound();
  const [c, ph, cfg] = await Promise.all([getContent(), getPhotos(), getConfig()]), d = 1 - cfg.farmDiscount / 100;
  const r = (i: 0 | 1) => rs(Math.round(h === "farm" ? (cfg.rates.papa.regular[i] + cfg.rates.nest.regular[i]) * d : cfg.rates[h].regular[i]) * 100);
  const facts: [string, string][] = [["Bedrooms", { papa: "3", nest: "1", farm: "4, across Papa’s Villa and The Nest" }[h]], ["Guests included", `${cfg.base[h]}`], ["Most guests", `${cfg.max[h]}, not counting children under 5`], ["Each extra guest", `${rs(Math.round(cfg.extraGuest * (h === "farm" ? d : 1)) * 100)} a night`], ["Monday to Friday", `${r(0)} a night`], ["Saturday and Sunday", `${r(1)} a night`], ["Breakfast", "Complimentary for every guest"], ["Pools, gardens and lawns", h === "farm" ? "Yours alone, along with the full two acres" : "Shared with guests in the other villa"], ["Check-in and check-out", "12:30 pm and 10:30 am"]];
  return <Site><div className={`banner on-dark ${h}`}><h1>{HOME_NAME[h]}</h1><p>{{ papa: c.papaText, nest: c.nestText, farm: c.farmText }[h]}</p><Link className="btn light" href={`/book?home=${h}`}>See live dates</Link></div>
    {ph[h].length > 0 && <div className="page" style={{ paddingBottom: 0 }}><div className="grid-pics">{ph[h].map((id) => <Pic key={id} id={id} alt={HOME_NAME[h]} small />)}</div></div>}
    <div className="page" style={{ maxWidth: 900 }}><table><tbody>{facts.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table><p className="hint" style={{ marginTop: 18 }}>Prices include GST. Festivals and busy dates cost more; the booking calendar shows the exact price for every night. Please read the <a href="/policies#rules">house rules</a> before you book.</p></div></Site>;
}
