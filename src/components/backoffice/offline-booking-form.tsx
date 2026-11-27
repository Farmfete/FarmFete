"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, Copy } from "lucide-react";
import { createOfflineAction, quoteOfflineAction, type OfflineQuoteResult } from "@/app/actions/backoffice";
import { formatINR } from "@/lib/format/money";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Unit = { id: string; name: string; maxOccupancy: number };
type AddOn = { id: string; name: string; pricePaise: number; priceType: string };
type Account = { id: string; name: string; subtype: string };
type BookingType = "PHONE" | "WALK_IN" | "WHATSAPP" | "REFERRAL" | "AGENT" | "OTA" | "CORPORATE";
type PayMode = "record" | "link" | "on_account" | "hold";

const TYPES: [BookingType, string][] = [["PHONE", "Phone"], ["WALK_IN", "Walk-in"], ["WHATSAPP", "WhatsApp"], ["OTA", "OTA"], ["CORPORATE", "Corporate"], ["REFERRAL", "Referral"], ["AGENT", "Travel agent"]];
const OTAS = [["AIRBNB", "Airbnb"], ["BOOKING_COM", "Booking.com"], ["MAKEMYTRIP", "MakeMyTrip"], ["AGODA", "Agoda"], ["FAMILYFARMS", "FamilyFarms"], ["OTHER", "Other"]] as const;
const METHODS = [["CASH", "Cash"], ["UPI_TO_BANK", "UPI"], ["BANK_TRANSFER", "Bank transfer"], ["CARD_POS", "Card (POS)"], ["CHEQUE", "Cheque"]] as const;

const input = "h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs aria-invalid:border-destructive";
const toPaise = (s: string) => {
  const n = Number(s.replace(/[,₹\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

export type Prefill = {
  enquiryId?: string; bookingType?: BookingType; name?: string; phone?: string; email?: string; occasion?: string; requests?: string;
  adults?: number; childAges?: number[]; pets?: number; unitId?: string; mealPlan?: string; addOns?: { addOnId: string; quantity: number }[]; checkIn?: string; checkOut?: string;
};

function F({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5 text-sm", className)}>
      <span className="font-medium">{label}</span>
      {children}
      {error ? <span className="block text-xs text-destructive">{error}</span> : hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export function OfflineBookingForm({ units, mealPlans, addOns, accounts, defaults, canRecord, isOwner, prefill = {} }: {
  units: Unit[]; mealPlans: { code: string; name: string }[]; addOns: AddOn[]; accounts: Account[];
  defaults: { checkIn: string; checkOut: string }; canRecord: boolean; isOwner: boolean; prefill?: Prefill;
}) {
  const router = useRouter();
  const [type, setType] = useState<BookingType>(prefill.bookingType ?? "PHONE");
  const [ota, setOta] = useState<string>("AIRBNB");
  const [otaRef, setOtaRef] = useState("");
  const [unitId, setUnitId] = useState(prefill.unitId && units.some((u) => u.id === prefill.unitId) ? prefill.unitId : units[0]?.id ?? "");
  const [checkIn, setCheckIn] = useState(defaults.checkIn);
  const [checkOut, setCheckOut] = useState(defaults.checkOut);
  const [adults, setAdults] = useState(prefill.adults ?? 2);
  const [kids, setKids] = useState(prefill.childAges?.join(", ") ?? "");
  const [pets, setPets] = useState(prefill.pets ?? 0);
  const [mealPlan, setMealPlan] = useState(prefill.mealPlan ?? "");
  const [extras, setExtras] = useState<Record<string, number>>(Object.fromEntries((prefill.addOns ?? []).map((a) => [a.addOnId, a.quantity])));
  const [promo, setPromo] = useState("");
  const [discount, setDiscount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [override, setOverride] = useState("");
  const [guest, setGuest] = useState({ name: prefill.name ?? "", phone: prefill.phone ?? "", email: prefill.email ?? "", arrivalEta: "", occasion: prefill.occasion ?? "", specialRequests: prefill.requests ?? "" });
  const [gst, setGst] = useState(false);
  const [billing, setBilling] = useState({ name: "", gstin: "", address: "" });
  const [deposit, setDeposit] = useState("");
  const [chosenMode, setMode] = useState<PayMode>(canRecord ? "record" : "link");
  const [linkPlan, setLinkPlan] = useState<"ADVANCE" | "FULL">("ADVANCE");
  const [pay, setPay] = useState({ amount: "", method: "CASH", accountId: "", reference: "" });
  const [quote, setQuote] = useState<OfflineQuoteResult | null>(null);
  const [quoting, startQuote] = useTransition();
  const [saving, startSave] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ code: string; link: string | null; message: string } | null>(null);

  const onAccountAllowed = type === "OTA" || type === "CORPORATE";
  const mode: PayMode = chosenMode === "on_account" && !onAccountAllowed ? (canRecord ? "record" : "link") : chosenMode;

  const childAges = useMemo(() => kids.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 17), [kids]);
  const stay = useMemo(() => ({
    unitId, checkIn, checkOut, adults, childAges, pets, mealPlan: mealPlan || undefined, promoCode: promo || undefined,
    addOns: Object.entries(extras).filter(([, q]) => q > 0).map(([addOnId, quantity]) => ({ addOnId, quantity })),
    discountPaise: toPaise(discount), discountReason: discountReason || undefined, overrideReason: override || undefined, bookingType: type,
    // a returning guest (known by phone) gets the repeat-guest discount in the live price too
    guestPhone: guest.phone.replace(/\D/g, "").length >= 10 ? guest.phone : undefined,
  }), [unitId, checkIn, checkOut, adults, childAges, pets, mealPlan, promo, extras, discount, discountReason, override, type, guest.phone]);

  // Live price from the same engine as the website (debounced).
  useEffect(() => {
    if (!unitId || checkOut <= checkIn) return;
    const t = setTimeout(() => startQuote(async () => setQuote(await quoteOfflineAction(stay))), 350);
    return () => clearTimeout(t);
  }, [stay, unitId, checkIn, checkOut]);

  const q = quote?.ok ? quote : null;
  const accountsFor = (method: string) => accounts.filter((a) => (method === "CASH" ? a.subtype === "CASH" : a.subtype === "BANK"));

  function submit() {
    setError(null);
    setFieldErrors({});
    const payment =
      mode === "record" ? { mode, amountPaise: toPaise(pay.amount), method: pay.method as "CASH", accountId: pay.accountId, reference: pay.reference || undefined }
      : mode === "link" ? { mode, plan: linkPlan }
      : mode === "on_account" ? { mode }
      : { mode, hours: 24 };
    startSave(async () => {
      const r = await createOfflineAction({
        stay, guest: { ...guest, billing: gst ? billing : undefined }, ota: type === "OTA" ? { channel: ota as "AIRBNB", reference: otaRef } : undefined,
        securityDepositPaise: toPaise(deposit), payment, enquiryId: prefill.enquiryId,
      });
      if (r.ok) setDone({ code: r.code, link: r.paymentLink, message: r.message });
      else { setError(r.error); setFieldErrors(r.fieldErrors ?? {}); }
    });
  }

  if (done) {
    return (
      <Card>
        <CardHeader><CardTitle>{done.code} saved</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p>{done.message}</p>
          {done.link ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
              <code className="break-all">{done.link}</code>
              <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(done.link!)}><Copy aria-hidden /> Copy link</Button>
              <a className={buttonVariants({ size: "sm", variant: "outline" })} href={`https://wa.me/${guest.phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Hi ${guest.name.split(" ")[0]}, here is the link to pay for your FarmFete stay ${done.code}: ${done.link}`)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
            </div>
          ) : null}
          <div className="flex gap-3">
            <Link href={`/manager/bookings/${done.code}`} className={buttonVariants({ size: "sm" })}>Open booking</Link>
            <Button type="button" size="sm" variant="outline" onClick={() => { setDone(null); router.refresh(); }}>Take another</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const unit = units.find((u) => u.id === unitId);
  return (
    <form className="grid gap-4 lg:grid-cols-[1fr_20rem]" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Stay</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">How the booking came in</legend>
              <div className="flex flex-wrap gap-2">
                {TYPES.map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={type === v} onClick={() => setType(v)} className={cn("rounded-full border px-3 py-1 text-sm", type === v ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</button>
                ))}
              </div>
            </fieldset>
            {type === "OTA" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <F label="OTA"><select className={input} value={ota} onChange={(e) => setOta(e.target.value)}>{OTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></F>
                <F label="OTA reservation number" error={fieldErrors.ota}><input className={input} value={otaRef} onChange={(e) => setOtaRef(e.target.value)} required /></F>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <F label="Home" className="sm:col-span-3"><select className={input} value={unitId} onChange={(e) => setUnitId(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.name} · up to {u.maxOccupancy}</option>)}</select></F>
              <F label="Check-in"><input type="date" className={input} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} required /></F>
              <F label="Check-out"><input type="date" className={input} value={checkOut} min={checkIn} onChange={(e) => setCheckOut(e.target.value)} required /></F>
              <F label="Meal plan"><select className={input} value={mealPlan} onChange={(e) => setMealPlan(e.target.value)}><option value="">Default for this home</option>{mealPlans.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</select></F>
              <F label="Adults"><input type="number" min={1} max={unit?.maxOccupancy ?? 60} className={input} value={adults} onChange={(e) => setAdults(Number(e.target.value))} /></F>
              <F label="Children's ages" hint="e.g. 4, 9"><input className={input} value={kids} onChange={(e) => setKids(e.target.value)} /></F>
              <F label="Pets"><input type="number" min={0} max={10} className={input} value={pets} onChange={(e) => setPets(Number(e.target.value))} /></F>
            </div>
            {addOns.length ? (
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Add-ons</legend>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {addOns.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                      <span>{a.name}<span className="block text-xs text-muted-foreground">{formatINR(a.pricePaise)} {a.priceType === "PER_PERSON" ? "per person" : a.priceType === "PER_NIGHT" ? "per night" : "per booking"}</span></span>
                      <input type="number" min={0} max={20} aria-label={`${a.name} quantity`} className="h-8 w-16 rounded-md border bg-transparent px-2" value={extras[a.id] ?? 0} onChange={(e) => setExtras({ ...extras, [a.id]: Number(e.target.value) })} />
                    </li>
                  ))}
                </ul>
              </fieldset>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <F label="Promo code"><input className={input} value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} /></F>
              <F label="Discount (₹)" hint={isOwner ? undefined : "Managers are capped by the property's discount limit"}><input inputMode="decimal" className={input} value={discount} onChange={(e) => setDiscount(e.target.value)} /></F>
              <F label="Reason for discount" error={fieldErrors.discountReason}><input className={input} value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} required={toPaise(discount) > 0} /></F>
            </div>
            {q && !q.quote.bookable ? (
              <F label="Reason to override the stay rule" hint={q.quote.restrictions.map((r) => r.message).join("; ")}>
                <input className={input} value={override} onChange={(e) => setOverride(e.target.value)} />
              </F>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Guest</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <F label="Full name" error={fieldErrors.guest}><input className={input} value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} required /></F>
            <F label="Phone" hint="Their WhatsApp number, with country code if outside India"><input type="tel" className={input} value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: e.target.value })} required /></F>
            <F label="Email"><input type="email" className={input} value={guest.email} onChange={(e) => setGuest({ ...guest, email: e.target.value })} /></F>
            <F label="Arrival time"><input type="time" className={input} value={guest.arrivalEta} onChange={(e) => setGuest({ ...guest, arrivalEta: e.target.value })} /></F>
            <F label="Occasion"><input className={input} value={guest.occasion} onChange={(e) => setGuest({ ...guest, occasion: e.target.value })} placeholder="Birthday, anniversary…" /></F>
            <F label="Special requests" className="sm:col-span-2"><textarea className="min-h-20 w-full rounded-md border bg-transparent px-3 py-2 text-sm" value={guest.specialRequests} onChange={(e) => setGuest({ ...guest, specialRequests: e.target.value })} /></F>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="size-4 accent-primary" checked={gst} onChange={(e) => setGst(e.target.checked)} /> Bill to a company (GST invoice)</label>
            {gst ? (
              <>
                <F label="Company name"><input className={input} value={billing.name} onChange={(e) => setBilling({ ...billing, name: e.target.value })} required /></F>
                <F label="GSTIN"><input className={input} value={billing.gstin} onChange={(e) => setBilling({ ...billing, gstin: e.target.value.toUpperCase() })} required /></F>
                <F label="Billing address" className="sm:col-span-2"><input className={input} value={billing.address} onChange={(e) => setBilling({ ...billing, address: e.target.value })} required /></F>
              </>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Payment</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div role="radiogroup" aria-label="Payment" className="grid gap-2 sm:grid-cols-2">
              {([
                ["record", "Money received now", "Cash, UPI, bank or card. Confirms once someone else verifies it.", canRecord],
                ["link", "Send a payment link", "Razorpay link to the guest. Confirms when they pay.", true],
                ["on_account", "On account", "OTA collects, or the company pays on invoice. Confirms now.", onAccountAllowed],
                ["hold", "Just hold the dates", "Keeps them for 24 hours while the guest decides.", true],
              ] as const).filter(([, , , ok]) => ok).map(([v, l, d]) => (
                <label key={v} className={cn("cursor-pointer rounded-md border p-3 text-sm", mode === v && "border-primary ring-1 ring-primary")}>
                  <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="sr-only" />
                  <span className="font-medium">{l}</span>
                  <span className="block text-xs text-muted-foreground">{d}</span>
                </label>
              ))}
            </div>
            {mode === "record" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <F label="Amount received (₹)" hint={q ? `Advance to confirm: ${formatINR(q.advancePaise)}` : undefined}><input inputMode="decimal" className={input} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} required /></F>
                <F label="How"><select className={input} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value, accountId: "" })}>{METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></F>
                <F label="Into"><select className={input} value={pay.accountId} onChange={(e) => setPay({ ...pay, accountId: e.target.value })} required><option value="">Choose…</option>{accountsFor(pay.method).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></F>
                {pay.method !== "CASH" ? <F label="UTR / reference"><input className={input} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} required /></F> : null}
              </div>
            ) : mode === "link" ? (
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="radio" checked={linkPlan === "ADVANCE"} onChange={() => setLinkPlan("ADVANCE")} className="accent-primary" /> Advance{q ? ` (${formatINR(q.advancePaise)})` : ""}</label>
                <label className="flex items-center gap-2"><input type="radio" checked={linkPlan === "FULL"} onChange={() => setLinkPlan("FULL")} className="accent-primary" /> Full amount{q ? ` (${formatINR(q.quote.totalPaise)})` : ""}</label>
              </div>
            ) : null}
            <F label="Refundable security deposit (₹)" hint="Kept apart from the bill and returned at check-out (less any damages). Leave empty for none.">
              <input inputMode="decimal" className={cn(input, "sm:w-48")} value={deposit} onChange={(e) => setDeposit(e.target.value)} />
            </F>
          </CardContent>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-4 lg:self-start">
        <Card>
          <CardHeader><CardTitle className="text-base">Price</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm" aria-live="polite">
            {quote && !quote.ok ? <p className="flex gap-2 text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{quote.error}</p> : null}
            {q ? (
              <>
                <ul className="space-y-1">
                  {q.quote.lines.map((l, i) => (
                    <li key={i} className="flex justify-between gap-3"><span className="text-muted-foreground">{l.description}</span><span className="tabular-nums">{formatINR(l.amountPaise)}</span></li>
                  ))}
                </ul>
                <div className="space-y-1 border-t pt-2">
                  <div className="flex justify-between"><span>GST{q.quote.taxProvisional ? " (provisional)" : ""}</span><span className="tabular-nums">{formatINR(q.quote.taxPaise)}</span></div>
                  <div className="flex justify-between text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatINR(q.quote.totalPaise)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>Advance ({q.advancePercent}%)</span><span className="tabular-nums">{formatINR(q.advancePaise)}</span></div>
                  {toPaise(deposit) ? <div className="flex justify-between text-muted-foreground"><span>Security deposit (separate)</span><span className="tabular-nums">{formatINR(toPaise(deposit))}</span></div> : null}
                </div>
                {q.quote.rulesApplied.length ? <p className="text-xs text-muted-foreground">{q.quote.rulesApplied.map((r) => r.label).join(" · ")}</p> : null}
                {!q.quote.bookable ? <p className="text-xs text-amber-700 dark:text-amber-400">{q.quote.restrictions.map((r) => r.message).join("; ")}. Give a reason to override.</p> : null}
              </>
            ) : quoting ? <p className="text-muted-foreground">Pricing…</p> : <p className="text-muted-foreground">Choose the home and dates.</p>}
            {error ? <p role="alert" className="text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={saving || !q}>{saving ? "Saving…" : mode === "on_account" ? "Confirm booking" : mode === "link" ? "Hold and create link" : mode === "record" ? "Save booking and payment" : "Hold the dates"}</Button>
          </CardContent>
        </Card>
      </aside>
    </form>
  );
}
