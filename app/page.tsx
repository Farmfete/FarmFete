import Link from "next/link";
import { Site } from "@/components/site"; import { Icon, Pic } from "@/components/brand"; import { HeroVideo } from "@/components/video"; import { MARK } from "@/lib/brand";
import { faqItems, linkParts, wa } from "@/lib/content"; import { getConfig, getContent, getPhotos, getVideo } from "@/lib/settings"; import { HOMES, HOME_NAME, type Home } from "@/lib/config"; import { addDays, today } from "@/lib/dates"; import { rs } from "@/lib/money";
export const dynamic = "force-dynamic";
export default async function Page() {
  const [c, ph, cfg, vid] = await Promise.all([getContent(), getPhotos(), getConfig(), getVideo()]), t = today();
  const from = (h: Home) => { const p = cfg.rates.papa.regular[0], n = cfg.rates.nest.regular[0]; return h === "papa" ? p : h === "nest" ? n : Math.round((p + n) * (1 - cfg.farmDiscount / 100)); };
  const text = { papa: c.papaText, nest: c.nestText, farm: c.farmText }, rooms = { papa: "3 bedrooms", nest: "1 bedroom", farm: "4 bedrooms in 2 villas" };
  const ld = { "@context": "https://schema.org", "@type": "LodgingBusiness", name: "FarmFete", description: c.heroText, telephone: "+91" + c.phone, address: { "@type": "PostalAddress", streetAddress: c.address, addressRegion: "Chhattisgarh", addressCountry: "IN" }, url: process.env.SITE_URL ?? "https://farmfete.in", sameAs: [c.instagram].filter(Boolean), checkinTime: "12:30", checkoutTime: "10:30" };
  return <Site>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
    <div className="hero on-dark"><div className="words"><h1>{c.heroTitle}</h1><p>{c.heroText}</p></div>
      <div className={`scene${ph.hero || vid.id ? " photo" : ""}`}>
        {ph.hero && <img src={`/media/${ph.hero}`} srcSet={`/media/${ph.hero}?s=1 800w, /media/${ph.hero} 2000w`} sizes="(max-width:820px) 200vw, 130vw" alt="FarmFete, beside Kurud Lake" fetchPriority="high" />}
        {vid.id && <HeroVideo key={vid.id} id={vid.id} parts={vid.parts} />}
        <svg viewBox="895 86 519 196" aria-hidden>
          {!ph.hero && !vid.id && [["#102260", 0], ["#1B3075", 46], ["#29407F", 92], ["#3A5189", 138]].map(([f, y]) => <path key={f} d={`${MARK}V900H895Z`} transform={`translate(0 ${y})`} fill={f as string} />)}
          {(ph.hero || vid.id) && <path d={`${MARK}V80H895Z`} fill="#2D4A2B" />}
          <path className="stroke" d={MARK} pathLength={1} fill="none" stroke="#EBE2D9" strokeWidth="5" /></svg></div>
      <div className="search"><form action="/book"><label>Check-in<input type="date" name="in" min={t} max={addDays(t, 365)} defaultValue={addDays(t, 14)} /></label><label>Check-out<input type="date" name="out" min={addDays(t, 1)} defaultValue={addDays(t, 15)} /></label>
        <label>Guests<select name="guests" defaultValue="2">{Array.from({ length: cfg.max.farm }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label><button className="btn">Check dates</button></form></div></div>
    <section className="pad about"><h2>{c.aboutTitle}</h2><div><p>{c.aboutText}</p><span style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><Link className="btn line" href="/visit#map">See the farm map</Link>{c.videoUrl && <a className="btn line" href={c.videoUrl}>Watch the film</a>}</span></div></section>
    <div className="stays on-dark" id="stays">{HOMES.map((h) => <Link key={h} href={`/stay/${h}`} className={`stay ${h}`}><span className="pic"><Pic id={ph[h][0]} alt={HOME_NAME[h]} /></span>
      <div className="txt"><h3>{HOME_NAME[h]}</h3><p>{text[h]}</p><div className="facts">{rooms[h]}, up to {cfg.max[h]} guests<br />From {rs(from(h) * 100)} a night, breakfast and GST included</div><span className="btn light">See {HOME_NAME[h]}</span></div></Link>)}</div>
    <section className="two"><div className="pad"><h2>{c.foodTitle}</h2><p>{c.foodText}</p><Link className="btn" href="/menu">See the menu</Link></div><div className="pic" style={{ ["--c" as string]: "var(--sage)" }}><Pic id={ph.food} alt="A meal at FarmFete" /></div></section>
    <section className="two" style={{ background: "var(--linen)" }}><div className="pic" style={{ ["--c" as string]: "var(--cocoa)" }}><Pic id={ph.events} alt="A celebration at FarmFete" /></div><div className="pad"><h2>{c.eventsTitle}</h2><p>{c.eventsText}</p><Link className="btn" href="/events">See event hosting</Link></div></section>
    <section className={c.petsTitle || c.petsText ? "two" : ""}>{(c.petsTitle || c.petsText) && <div className="pad" style={{ color: "var(--forest)" }}><Icon name="paws" /><h2>{c.petsTitle}</h2><p style={{ color: "var(--ink)" }}>{c.petsText}</p></div>}
      <div className="pad" style={{ color: "var(--forest)" }}><Icon name="guest" /><h2>{c.visitTitle}</h2><p style={{ color: "var(--ink)" }}>{c.visitText}</p><a className="btn line" href={c.mapsUrl}>Open in Google Maps</a></div></section>
    <section className="pad faq"><h2>Before you book</h2><div>{faqItems(c.faq).map(([q, a]) => <details key={q}><summary>{q}</summary><p>{linkParts(a).map((x, i) => x.href ? <a key={i} href={x.href}>{x.text}</a> : x.text)}</p></details>)}<p style={{ marginTop: 24 }}>Something else? <a href={wa(c.phone, "Hello FarmFete, I have a question.")}>Ask us on WhatsApp</a>.</p></div></section>
  </Site>;
}
