import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ZodError } from "zod";
import { publicQuote } from "@/server/availability/public";
import { InvalidRequest } from "@/server/availability/engine";
import { PageHero } from "@/components/site/site-header";
import { EnquiryForm } from "@/components/site/enquiry-form";
import { TrackOnMount } from "@/components/site/analytics";
import { inr, whatsappHref } from "@/components/site/links";
import { Photo } from "@/components/site/photo";
import { Checkout } from "@/components/site/checkout/checkout";
import { checkoutExtras, checkoutToday } from "@/server/payments/checkout";
import { gatewayFromEnv } from "@/server/payments/gateway";
import { siteData } from "@/server/site/content";
import { localAuthAllowed } from "@/lib/auth/local-mode";
import { t as label } from "@/lib/content/labels";

export const metadata: Metadata = { title: "Book your stay", robots: { index: false } };
const human = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// access: public-system — checkout data comes from checkoutExtras/publicQuote (system role, no PII);
// the steps call /api/checkout/*. Without Razorpay keys it falls back to a booking request (/api/enquiry).
export default async function Book({ searchParams }: PageProps<"/book">) {
  return (
    <>
      <PageHero title={label((await siteData()).labels, "book.title")} />
      {/* the space is held whether the streamed step is taller or shorter, so the footer never jumps (CLS 0) */}
      <div className="min-h-[70vh]"><Suspense fallback={null}><BookBody searchParams={searchParams} /></Suspense></div>
    </>
  );
}

async function BookBody({ searchParams }: { searchParams: PageProps<"/book">["searchParams"] }) {
  if (!gatewayFromEnv()) return <RequestBody searchParams={searchParams} />;
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const [extras, site, today] = [await checkoutExtras(), await siteData(), await checkoutToday()];
  const thumbs = Object.fromEntries(site.units.map((u) => [u.id, <Photo key={u.id} img={u.photos[0]} seed={u.name} sizes="160px" className="absolute inset-0" />]));
  const childAges = one("children").split(",").filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 17);
  const wa = site.settings.whatsappE164 ? whatsappHref(site.settings.whatsappE164, "Hi! I'd like to book a stay.") : null;
  return (
    <Checkout
      initial={{ unitId: /^[0-9a-f-]{36}$/.test(one("unit")) ? one("unit") : null, checkIn: /^\d{4}-\d{2}-\d{2}$/.test(one("checkIn")) ? one("checkIn") : "", checkOut: /^\d{4}-\d{2}-\d{2}$/.test(one("checkOut")) ? one("checkOut") : "", adults: Math.min(30, Math.max(1, Number(one("adults")) || 2)), childAges, pets: 0 }}
      today={today} extras={extras} thumbs={thumbs} otpEnabled={!!process.env.NEXT_PUBLIC_SUPABASE_URL || localAuthAllowed()} contactHref={wa} labels={site.labels}
    />
  );
}

async function RequestBody({ searchParams }: { searchParams: PageProps<"/book">["searchParams"] }) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const params = { property: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete", unitId: one("unit"), checkIn: one("checkIn"), checkOut: one("checkOut"), adults: one("adults") || "2", childAges: one("children"), mealPlan: one("meal") || undefined, promoCode: one("promo") || undefined };
  let r: Awaited<ReturnType<typeof publicQuote>> | null = null;
  let error: string | null = null;
  try { r = await publicQuote(params); } catch (e) {
    if (e instanceof InvalidRequest) error = e.message;
    else if (e instanceof ZodError) error = "Pick your dates on the calendar first.";
    else throw e;
  }
  if (!r) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-16 sm:px-8">
        <p className="text-xl">{error}</p>
        <Link href="/#nights" className="btn btn-main mt-6">Choose dates</Link>
      </div>
    );
  }
  const q = r.quote;
  const children = params.childAges ? params.childAges.split(",").filter(Boolean).length : 0;
  return (
    <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 sm:px-8 lg:grid-cols-[1fr_1.2fr]">
      <TrackOnMount event="begin_checkout" params={{ currency: "INR", value: Math.round(q.totalPaise / 100), items: [{ item_id: r.unit.id, item_name: r.unit.name, price: Math.round((q.subtotalPaise - q.discountPaise) / 100), quantity: 1 }] }} />
      <section aria-labelledby="sum-h">
        <h2 id="sum-h" className="text-3xl">{r.unit.name}</h2>
        <p className="mt-1 text-lg text-ink/75">{human(q.checkIn)} to {human(q.checkOut)}, {q.nights} night{q.nights === 1 ? "" : "s"}, {q.guests.adults} adult{q.guests.adults === 1 ? "" : "s"}{children ? `, ${children} child${children === 1 ? "" : "ren"}` : ""}</p>
        {!r.available ? <p role="alert" className="mt-4 rounded-md bg-marigold/25 p-3">These nights aren&apos;t free for {r.unit.name} any more. <Link href="/#nights" className="underline">Pick other dates</Link>.</p> : null}
        {q.restrictions.length ? <p role="alert" className="mt-4 rounded-md bg-marigold/25 p-3">{q.restrictions.map((x) => x.message).join(". ")}.</p> : null}
        <table className="mt-8 w-full text-left">
          <caption className="sr-only">Price breakdown</caption>
          <tbody className="divide-y divide-ink/10 border-y border-ink/15">
            {q.lines.map((l, i) => (
              <tr key={i}><td className="py-2.5 pr-3">{l.description}</td><td className={`py-2.5 text-right tabular-nums ${l.amountPaise < 0 ? "text-field" : ""}`}>{l.amountPaise < 0 ? "−" : ""}{inr(Math.abs(l.amountPaise))}</td></tr>
            ))}
            {q.taxes.map((t) => <tr key={t.rateBp} className="text-ink/70"><td className="py-2.5">GST {t.rateBp / 100}%</td><td className="py-2.5 text-right tabular-nums">{inr(t.taxPaise)}</td></tr>)}
          </tbody>
          <tfoot><tr><th scope="row" className="pt-4 text-left font-display text-2xl font-normal">Total</th><td className="pt-4 text-right font-display text-2xl tabular-nums">{inr(q.totalPaise)}</td></tr></tfoot>
        </table>
        {q.promo && !q.promo.applied ? <p className="mt-3 text-sm text-[#b3261e]">{q.promo.reason}</p> : null}
        <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
          {Object.entries({ unit: params.unitId, checkIn: params.checkIn, checkOut: params.checkOut, adults: params.adults, children: params.childAges }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <label className="text-sm"><span className="mb-1 block">Promo code</span><input name="promo" defaultValue={params.promoCode} className="w-40 rounded-md border border-ink/20 bg-white/70 px-3 py-2 uppercase" /></label>
          <button className="btn btn-outline px-4 py-2">Apply</button>
        </form>
        {q.taxProvisional ? <p className="mt-6 text-sm text-ink/75">GST shown is an estimate until our tax set-up is finalised; your bill shows the final amount.</p> : null}
      </section>
      <section aria-labelledby="req-h" className="rounded-sm bg-ink p-6 text-ivory sm:p-8">
        <h2 id="req-h" className="text-3xl">Your details</h2>
        <p className="mt-2 text-ivory/80">We&apos;ll confirm the dates are yours and tell you how to pay. Your booking is confirmed once payment is received.</p>
        <div className="mt-6">
          <EnquiryForm kind="stay" tone="dark" submitLabel="Request these dates" analyticsValuePaise={q.totalPaise}
            defaults={{ checkIn: q.checkIn, checkOut: q.checkOut, adults: q.guests.adults, children, interest: `${r.unit.name} · ${inr(q.totalPaise)} quoted${q.promo?.applied ? ` · promo ${q.promo.code}` : ""}` }} />
        </div>
      </section>
    </div>
  );
}
