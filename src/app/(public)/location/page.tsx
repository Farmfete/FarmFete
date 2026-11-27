import { siteData } from "@/server/site/content";
import { PageHero } from "@/components/site/site-header";
import { Plate } from "@/components/site/plate";
import { whatsappHref } from "@/components/site/links";
import { pageMetadata } from "@/components/site/meta";
import { PageSections } from "@/components/site/sections";

export const generateMetadata = () => pageMetadata("location");

// access: public-anon — siteData() runs as the anonymous role.
export default async function Location() {
  const data = await siteData();
  const t = data.pages.location.text;
  const p = data.property;
  const s = data.settings;
  const known = p.city !== "To be confirmed";
  const ways = [["By road", t.byRoad], ["By train", t.byTrain], ["By air", t.byAir], ["Nearby", t.nearby]].filter(([, v]) => v);
  const mapsHref = p.mapUrl ?? (p.latitude && p.longitude ? `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}` : null);
  return (
    <>
      <PageHero title={t.heading} intro={t.intro}>
        {s.nearestCity && s.distanceKm ? <p className="mt-6 font-display text-3xl text-ivory">{s.distanceKm} km from {s.nearestCity}{s.driveTime ? `, ${s.driveTime} by road` : ""}.</p> : null}
      </PageHero>
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 sm:px-8 lg:grid-cols-[1.3fr_1fr]">
        <div className="overflow-hidden rounded-sm">
          {p.latitude && p.longitude ? (
            <iframe title={`Map showing ${p.name}`} loading="lazy" className="aspect-[4/3] w-full border-0" src={`https://www.openstreetmap.org/export/embed.html?bbox=${p.longitude - 0.08},${p.latitude - 0.05},${p.longitude + 0.08},${p.latitude + 0.05}&layer=mapnik&marker=${p.latitude},${p.longitude}`} />
          ) : <Plate seed="map-farm" motif="trees" time="day" className="aspect-[4/3] w-full" label="Illustration of the farm" />}
        </div>
        <div className="space-y-8">
          {known ? (
            <div>
              <h2 className="text-2xl">Address</h2>
              <address className="mt-2 text-lg not-italic leading-relaxed">{[p.addressLine1, p.addressLine2, `${p.city}, ${p.state} ${p.pincode}`].filter(Boolean).map((l) => <span key={l} className="block">{l}</span>)}</address>
            </div>
          ) : null}
          {mapsHref ? <a href={mapsHref} className="btn btn-main">Get directions in Google Maps</a> : null}
          {ways.map(([label, body]) => (
            <div key={label}>
              <h2 className="text-2xl">{label}</h2>
              <div className="prose-site mt-2 text-lg text-ink/80">{body!.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}</div>
            </div>
          ))}
          {!known && !ways.length ? <p className="text-lg text-ink/75">Directions will be added here soon. {s.whatsappE164 ? <a className="underline decoration-marigold decoration-2 underline-offset-4" href={whatsappHref(s.whatsappE164, "Hi, could you send me directions to the farm?")}>Ask us on WhatsApp</a> : "Contact us for the exact location."}</p> : null}
        </div>
      </div>
      <PageSections sections={data.sections} page="location" />
    </>
  );
}
