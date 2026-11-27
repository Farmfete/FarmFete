"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Minus, Plus, ShieldCheck, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { track, rupees } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { loadRazorpay, type RazorpayHandlerResponse } from "@/lib/payments/razorpay-client";
import { t } from "@/lib/content/labels";

// ── types shared with the server page ───────────────────────────────────────

export type CheckoutExtras = {
  addOns: { id: string; name: string; description: string | null; pricePaise: number; priceType: "PER_BOOKING" | "PER_PERSON" | "PER_NIGHT" }[];
  mealPlans: { code: string; name: string; meals: string[]; adultPricePaise: number; childPricePaise: number }[];
  policies: {
    houseRules: { version: number; status: string; title: string; body: string } | null;
    cancellation: { version: number; status: string; title: string; body: string } | null;
  };
  advancePercent: number;
  holdMinutes: number;
};
type Line = { kind: string; description: string; amountPaise: number; taxPaise: number; addOnId: string | null };
type QuoteView = {
  unitName: string; checkIn: string; checkOut: string; nights: number; lines: Line[]; taxes: { rateBp: number; taxablePaise: number; taxPaise: number }[];
  subtotalPaise: number; discountPaise: number; taxPaise: number; totalPaise: number; taxProvisional: boolean;
  promo: { code: string; applied: boolean; reason?: string; discountPaise: number } | null; restrictions: string[]; bookable: boolean;
};
type Option = { unitId: string; name: string; kind: string; sleeps: number; available: boolean; reason: string | null; quote?: QuoteView };
type Priced = { quote: QuoteView; payment: { advancePercent: number; advancePaise: number | null; fullPaise: number; holdMinutes: number } };
type Party = { checkIn: string; checkOut: string; adults: number; childAges: number[]; pets: number };

type Props = {
  initial: { unitId: string | null; checkIn: string; checkOut: string; adults: number; childAges: number[]; pets: number };
  today: string;
  extras: CheckoutExtras;
  thumbs: Record<string, ReactNode>;
  otpEnabled: boolean;
  contactHref: string | null;
  /** Owner-editable button and heading text (Website → Buttons & menu). */
  labels: Record<string, string>;
};

// ── helpers ─────────────────────────────────────────────────────────────────

const inr = (p: number) => `${p < 0 ? "−" : ""}₹${Math.round(Math.abs(p) / 100).toLocaleString("en-IN")}`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const human = (d: string) => { const x = new Date(`${d}T00:00:00Z`); return `${WD[x.getUTCDay()]} ${x.getUTCDate()} ${MON[x.getUTCMonth()]}`; };
const addDay = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nightsOf = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const PRICE_TYPE = { PER_BOOKING: "per stay", PER_PERSON: "per guest", PER_NIGHT: "per night" } as const;
const OCCASIONS = ["Just a getaway", "Birthday", "Anniversary", "Family get-together", "Friends' weekend", "Work offsite", "Other"];
const STEPS = ["Dates", "Extras", "Your details", "Pay"] as const;

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? "Something went wrong. Please try again."), { field: j.field as string | undefined, status: r.status });
  return j as T;
}

// ── small controls ──────────────────────────────────────────────────────────

function Stepper({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div><p className="font-medium">{label}</p>{hint ? <p className="text-sm text-ink/70">{hint}</p> : null}</div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)} className="grid size-10 place-items-center rounded-full border border-ink/25 disabled:opacity-35"><Minus className="size-4" aria-hidden /></button>
        <output aria-live="polite" className="w-6 text-center text-lg tabular-nums">{value}</output>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)} className="grid size-10 place-items-center rounded-full border border-ink/25 disabled:opacity-35"><Plus className="size-4" aria-hidden /></button>
      </div>
    </div>
  );
}

const field = "w-full rounded-md border border-ink/20 bg-white/80 px-3 py-2.5 text-base text-ink outline-none placeholder:text-ink/45 focus:border-field focus:ring-2 focus:ring-field/20";
const labelCls = "mb-1.5 block text-sm font-medium";

function Progress({ step, reached, go }: { step: number; reached: number; go: (s: number) => void }) {
  return (
    <nav aria-label="Booking steps" className="mx-auto max-w-6xl px-5 pt-6 sm:px-8">
      <ol className="grid grid-cols-4 gap-1.5">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const done = n < step;
          const current = n === step;
          return (
            <li key={s}>
              <button
                type="button" disabled={n > reached || current} onClick={() => go(n)} aria-current={current ? "step" : undefined}
                className="group block w-full text-left disabled:cursor-default"
              >
                <span className={cn("block h-1.5 rounded-full transition-colors", done ? "bg-field" : current ? "bg-marigold" : "bg-ink/12")} />
                <span className={cn("mt-2 flex items-center gap-1 text-xs sm:text-sm", current ? "font-semibold text-ink" : done ? "text-field group-enabled:underline" : "text-ink/55")}>
                  {done ? <Check className="size-3.5 shrink-0" aria-hidden /> : <span className="tabular-nums">{n}.</span>}
                  <span className="truncate">{s}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Breakdown({ q, compact }: { q: QuoteView; compact?: boolean }) {
  return (
    <table className="w-full text-left text-[15px]">
      <caption className="sr-only">Price breakdown</caption>
      <tbody className="divide-y divide-ink/10">
        {q.lines.map((l, i) => (
          <tr key={i}><td className="py-2 pr-3">{l.description}</td><td className={cn("py-2 text-right tabular-nums", l.amountPaise < 0 && "text-field")}>{inr(l.amountPaise)}</td></tr>
        ))}
        {q.taxes.filter((t) => t.taxPaise > 0).map((t) => (
          <tr key={t.rateBp} className="text-ink/70"><td className="py-2">GST {t.rateBp / 100}%</td><td className="py-2 text-right tabular-nums">{inr(t.taxPaise)}</td></tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-ink/25">
          <th scope="row" className={cn("pt-3 text-left font-normal", compact ? "text-lg" : "font-display text-2xl")}>Total</th>
          <td className={cn("pt-3 text-right tabular-nums", compact ? "text-lg font-semibold" : "font-display text-2xl")}>{inr(q.totalPaise)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

// ── the checkout ────────────────────────────────────────────────────────────

export function Checkout({ initial, today, extras, thumbs, otpEnabled, contactHref, labels }: Props) {
  const L = (k: string, v?: Record<string, string | number>) => t(labels, k, v);
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [reached, setReached] = useState(1);
  const [kind, setKind] = useState<"stay" | "event">("stay");
  const [party, setParty] = useState<Party>({ checkIn: initial.checkIn, checkOut: initial.checkOut, adults: initial.adults, childAges: initial.childAges, pets: initial.pets });
  const [unitId, setUnitId] = useState<string | null>(initial.unitId);
  const [options, setOptions] = useState<{ key: string; list: Option[] } | null>(null);
  const [optError, setOptError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const [mealPlan, setMealPlan] = useState<string>(extras.mealPlans.find((m) => m.code === "CP")?.code ?? extras.mealPlans[0]?.code ?? "");
  const [addOns, setAddOns] = useState<Record<string, number>>({});
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState("");
  const [priced, setPriced] = useState<{ key: string; data: Priced } | null>(null);
  const [quoteError, setQuoteError] = useState<{ key: string; msg: string } | null>(null);

  const [d, setD] = useState({ name: "", phone: "", email: "", occasion: OCCASIONS[0], eta: "13:00", requests: "", gst: false, billingName: "", gstin: "", billingAddress: "", accept: false });
  const [otp, setOtp] = useState<{ state: "idle" | "sending" | "sent" | "verifying" | "verified"; phone?: string; code: string; error?: string }>({ state: "idle", code: "" });
  const [detailsError, setDetailsError] = useState<string | null>(null);

  const [plan, setPlan] = useState<"ADVANCE" | "FULL">(extras.advancePercent > 0 ? "ADVANCE" : "FULL");
  const [pay, setPay] = useState<{ state: "idle" | "starting" | "open" | "confirming" | "released"; error?: string; holdExpiresAt?: string; code?: string; orderId?: string }>({ state: "idle" });
  const [now, setNow] = useState(() => Date.now());

  const partyKey = JSON.stringify(party);
  const partyOk = !!party.checkIn && !!party.checkOut && party.checkOut > party.checkIn && party.checkIn >= today && nightsOf(party.checkIn, party.checkOut) <= 30;
  const list = options?.key === partyKey ? options.list : null;
  const chosen = list?.find((o) => o.unitId === unitId && o.available) ?? null;

  // ── step 1: options for the party ──
  async function search(p: Party = party) {
    const key = JSON.stringify(p);
    setSearching(true);
    setOptError(null);
    try {
      const qs = new URLSearchParams({ checkIn: p.checkIn, checkOut: p.checkOut, adults: String(p.adults), children: p.childAges.join(","), pets: String(p.pets) });
      const r = await fetch(`/api/checkout/options?${qs}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setOptions({ key, list: j });
      track("select_dates", { check_in: p.checkIn, check_out: p.checkOut, adults: p.adults });
    } catch (e) {
      setOptError(e instanceof Error && e.message ? e.message : "Couldn't check availability. Please try again.");
    } finally {
      setSearching(false);
    }
  }
  const searchedOnce = useRef(false);
  useEffect(() => {
    // Arriving from a home page or the night strip with dates already chosen: look straight away.
    if (searchedOnce.current || !partyOk) return;
    searchedOnce.current = true;
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── steps 2–4: live price ──
  const addOnList = useMemo(() => Object.entries(addOns).filter(([, n]) => n > 0).map(([addOnId, quantity]) => ({ addOnId, quantity })), [addOns]);
  const quoteBody = unitId && partyOk ? { unitId, ...party, mealPlan: mealPlan || undefined, promoCode: promo || undefined, addOns: addOnList } : null;
  const quoteKey = quoteBody ? JSON.stringify(quoteBody) : null;
  const live = priced && priced.key === quoteKey ? priced.data : null;
  const shown = live ?? priced?.data ?? null; // keep the last price on screen while the new one loads
  const quoting = !!quoteKey && step >= 2 && !live && quoteError?.key !== quoteKey;
  useEffect(() => {
    if (!quoteKey || step < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch("/api/checkout/quote", { method: "POST", headers: { "content-type": "application/json" }, body: quoteKey, signal: ctl.signal })
        .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setPriced({ key: quoteKey, data: j }); })
        .catch((e) => { if (e.name !== "AbortError") setQuoteError({ key: quoteKey, msg: e.message || "Couldn't price that. Please try again." }); });
    }, 250);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [quoteKey, step]);

  // hold countdown
  useEffect(() => {
    if (!pay.holdExpiresAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [pay.holdExpiresAt]);
  const secondsLeft = pay.holdExpiresAt ? Math.max(0, Math.floor((Date.parse(pay.holdExpiresAt) - now) / 1000)) : null;

  function go(n: number) {
    setStep(n);
    setReached((r) => Math.max(r, n));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function choose(o: Option) {
    setUnitId(o.unitId);
    if (o.quote) track("begin_checkout", { currency: "INR", value: rupees(o.quote.totalPaise), items: [{ item_id: o.unitId, item_name: o.name, quantity: 1 }] });
    go(2);
  }

  // ── step 3: phone verification ──
  async function sendCode() {
    setOtp({ state: "sending", code: "" });
    try {
      await post("/api/checkout/otp", { action: "send", phone: d.phone });
      setOtp({ state: "sent", code: "" });
    } catch (e) {
      setOtp({ state: "idle", code: "", error: (e as Error).message });
    }
  }
  async function verifyCode() {
    setOtp((o) => ({ ...o, state: "verifying", error: undefined }));
    try {
      const r = await post<{ phone: string }>("/api/checkout/otp", { action: "verify", phone: d.phone, code: otp.code });
      setOtp({ state: "verified", phone: r.phone, code: "" });
    } catch (e) {
      setOtp((o) => ({ ...o, state: "sent", error: (e as Error).message }));
    }
  }
  const phoneVerified = otp.state === "verified";
  function detailsProblem(): string | null {
    if (d.name.trim().length < 2) return "Enter the name the booking is under";
    if (!phoneVerified) return "Verify your mobile number with the code we send";
    if (!/^\S+@\S+\.\S+$/.test(d.email.trim())) return "Enter an email for your confirmation and invoice";
    if (d.gst && (!d.billingName.trim() || !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(d.gstin.trim().toUpperCase()) || d.billingAddress.trim().length < 10)) return "Complete the business details, or turn GST invoice off";
    if (!d.accept) return "Please accept the house rules, cancellation policy, terms and privacy notice";
    return null;
  }

  // ── step 4: hold + pay ──
  async function startPayment() {
    if (!quoteBody || !live) return;
    setPay({ state: "starting" });
    track("add_payment_info", { currency: "INR", value: rupees(live.quote.totalPaise), payment_type: plan === "ADVANCE" ? "advance" : "full" });
    try {
      const r = await post<{ code: string; orderId: string; keyId: string; amountPaise: number; holdExpiresAt: string; prefill: Record<string, string> }>("/api/checkout/start", {
        ...quoteBody, name: d.name, phone: otp.phone ?? d.phone, email: d.email, occasion: d.occasion, arrivalEta: d.eta || undefined,
        specialRequests: d.requests || undefined, acceptPolicies: d.accept, plan,
        billing: d.gst ? { name: d.billingName, gstin: d.gstin.toUpperCase(), address: d.billingAddress } : undefined,
      });
      setPay({ state: "open", holdExpiresAt: r.holdExpiresAt, code: r.code, orderId: r.orderId });
      await loadRazorpay();
      let settled = false;
      const rzp = new window.Razorpay!({
        key: r.keyId, order_id: r.orderId, amount: r.amountPaise, currency: "INR", name: "FarmFete", description: `${live.quote.unitName} · ${r.code}`,
        prefill: r.prefill, notes: { booking: r.code }, theme: { color: "#2e5134" },
        handler: async (resp: RazorpayHandlerResponse) => {
          settled = true;
          setPay((p) => ({ ...p, state: "confirming" }));
          // Ask the server to check with Razorpay; the webhook confirms too, whichever is first.
          await post("/api/checkout/callback", { orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature }).catch(() => {});
          router.push(`/book/done?${new URLSearchParams({ code: r.code, order: r.orderId })}`);
        },
        modal: {
          ondismiss: async () => {
            if (settled) return;
            await post("/api/checkout/abandon", { orderId: r.orderId, reason: "dismissed" }).catch(() => {});
            setPay({ state: "released", error: "Payment window closed, so we released the dates. You can try again — if they're still free, they're yours." });
          },
        },
      });
      rzp.on("payment.failed", (resp) => {
        setPay((p) => ({ ...p, error: resp.error?.description ? `${resp.error.description}. You can try another method in the same window.` : "That payment didn't go through. Try another method in the same window." }));
      });
      rzp.open();
    } catch (e) {
      const err = e as Error & { status?: number };
      setPay({ state: "idle", error: err.message });
      if (err.status === 409) { setOptions(null); }
    }
  }

  // ── layout ──
  const q = shown?.quote ?? chosen?.quote ?? null;
  const total = q?.totalPaise ?? null;
  const advancePaise = shown?.payment.advancePaise ?? null;
  const payNow = plan === "ADVANCE" && advancePaise ? advancePaise : total;
  const primary = (() => {
    if (step === 1) return null;
    if (step === 2) return { label: L("book.continue"), disabled: !live || !live.quote.bookable, onClick: () => go(3) };
    if (step === 3) return { label: L("book.toPayment"), disabled: false, onClick: () => { const p = detailsProblem(); setDetailsError(p); if (!p) go(4); } };
    return { label: pay.state === "starting" ? "Holding your dates…" : pay.state === "open" || pay.state === "confirming" ? "Waiting for payment…" : L("book.pay", { amount: payNow ? inr(payNow) : "" }), disabled: !live || pay.state === "starting" || pay.state === "open" || pay.state === "confirming", onClick: startPayment };
  })();

  return (
    <div className="pb-32 lg:pb-16">
      <Progress step={step} reached={reached} go={go} />
      <div className="mx-auto grid max-w-6xl gap-10 px-5 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {step === 1 ? (
            <section aria-labelledby="s1">
              <h2 id="s1" className="font-display text-3xl sm:text-4xl">When, and who&apos;s coming?</h2>
              <div role="radiogroup" aria-label="Booking type" className="mt-6 inline-flex rounded-full border border-ink/20 p-1">
                {(["stay", "event"] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn("rounded-full px-4 py-2 text-sm", kind === k ? "bg-ink text-ivory" : "text-ink/80")}>
                    {k === "stay" ? "Overnight stay" : "Day event or party"}
                  </button>
                ))}
              </div>
              {kind === "event" ? (
                <div className="mt-6 rounded-lg bg-haze/45 p-5">
                  <p className="text-lg">Events are planned with us personally — guest count, food, decor and timings change the price.</p>
                  <Link href="/events#enquire" className="btn btn-main mt-4">Plan an event with us</Link>
                </div>
              ) : (
                <>
                  <div className="mt-6 grid gap-4 sm:grid-cols-2">
                    <label><span className={labelCls}>Check-in</span><input type="date" className={field} min={today} value={party.checkIn} onChange={(e) => setParty((p) => ({ ...p, checkIn: e.target.value, checkOut: p.checkOut && p.checkOut > e.target.value ? p.checkOut : e.target.value ? addDay(e.target.value, 1) : "" }))} /></label>
                    <label><span className={labelCls}>Check-out</span><input type="date" className={field} min={party.checkIn ? addDay(party.checkIn, 1) : today} value={party.checkOut} onChange={(e) => setParty((p) => ({ ...p, checkOut: e.target.value }))} /></label>
                  </div>
                  {partyOk ? <p className="mt-2 text-sm text-ink/70">{nightsOf(party.checkIn, party.checkOut)} night{nightsOf(party.checkIn, party.checkOut) === 1 ? "" : "s"}: {human(party.checkIn)} to {human(party.checkOut)}</p> : null}
                  <div className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
                    <Stepper label="Adults" value={party.adults} min={1} max={30} onChange={(n) => setParty((p) => ({ ...p, adults: n }))} />
                    <div className="py-3">
                      <Stepper label="Children" hint="Age on the day of arrival" value={party.childAges.length} min={0} max={12} onChange={(n) => setParty((p) => ({ ...p, childAges: n > p.childAges.length ? [...p.childAges, 6] : p.childAges.slice(0, n) }))} />
                      {party.childAges.length ? (
                        <div className="flex flex-wrap gap-2 pb-1">
                          {party.childAges.map((a, i) => (
                            <label key={i} className="text-sm">
                              <span className="sr-only">Child {i + 1} age</span>
                              <select className="rounded-md border border-ink/20 bg-white/80 px-2 py-1.5" value={a} onChange={(e) => setParty((p) => ({ ...p, childAges: p.childAges.map((x, j) => (j === i ? Number(e.target.value) : x)) }))}>
                                {Array.from({ length: 18 }, (_, n) => <option key={n} value={n}>{n === 0 ? "Under 1" : `${n} yr${n === 1 ? "" : "s"}`}</option>)}
                              </select>
                            </label>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <Stepper label="Pets" hint="Dogs are welcome in most homes" value={party.pets} min={0} max={4} onChange={(n) => setParty((p) => ({ ...p, pets: n }))} />
                  </div>
                  <button type="button" disabled={!partyOk || searching} onClick={() => search()} className="btn btn-main mt-6 w-full px-6 py-3.5 disabled:opacity-50 sm:w-auto">
                    {searching ? "Checking…" : list ? "Check again" : "See what's free"}
                  </button>
                  {optError ? <p role="alert" className="mt-3 text-[#b3261e]">{optError}</p> : null}

                  {list ? (
                    <div className="mt-8" aria-live="polite">
                      <h3 className="text-xl">{list.some((o) => o.available) ? L("book.homesAvailable") : L("book.nothingAvailable")}</h3>
                      {!list.length ? <p className="mt-2 text-ink/75">No home sleeps {party.adults + party.childAges.length}. Try fewer guests, or take the Entire Farm.</p> : null}
                      <ul className="mt-4 space-y-3">
                        {list.map((o) => (
                          <li key={o.unitId}>
                            <button type="button" disabled={!o.available} onClick={() => choose(o)}
                              className={cn("flex w-full items-stretch gap-4 overflow-hidden rounded-lg border bg-white/60 text-left transition-colors", o.available ? "border-ink/15 hover:border-field" : "cursor-not-allowed border-ink/10 opacity-70", unitId === o.unitId && o.available && "border-field ring-2 ring-field/25")}>
                              <span className="relative w-28 shrink-0 sm:w-40">{thumbs[o.unitId]}</span>
                              <span className="flex min-w-0 flex-1 flex-col justify-center py-3 pr-4">
                                <span className="font-display text-xl">{o.name}</span>
                                <span className="text-sm text-ink/70">Sleeps up to {o.sleeps}</span>
                                {o.available && o.quote ? (
                                  <span className="mt-1.5"><span className="text-lg font-semibold tabular-nums">{inr(o.quote.totalPaise)}</span> <span className="text-sm text-ink/70">for {o.quote.nights} night{o.quote.nights === 1 ? "" : "s"}, incl. GST</span></span>
                                ) : (
                                  <span className="mt-1.5 text-sm text-[#8a4b00]">{o.reason ?? "Not available"}</span>
                                )}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          ) : null}

          {step === 2 ? (
            <section aria-labelledby="s2">
              <h2 id="s2" className="font-display text-3xl sm:text-4xl">Make it yours</h2>
              <fieldset className="mt-6">
                <legend className="text-lg font-medium">Meals</legend>
                <p className="text-sm text-ink/70">Home-style food from our kitchen, priced per person per night.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {extras.mealPlans.map((m) => (
                    <label key={m.code} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3", mealPlan === m.code ? "border-field bg-field/5" : "border-ink/15 bg-white/50")}>
                      <input type="radio" name="meal" className="mt-1 accent-field" checked={mealPlan === m.code} onChange={() => setMealPlan(m.code)} />
                      <span><span className="block font-medium">{m.name}</span><span className="text-sm text-ink/70">{m.adultPricePaise ? `${inr(m.adultPricePaise)} per adult per night` : "No meals included"}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {extras.addOns.length ? (
                <fieldset className="mt-8">
                  <legend className="text-lg font-medium">Add-ons</legend>
                  <ul className="mt-2 divide-y divide-ink/10 border-y border-ink/10">
                    {extras.addOns.map((a) => {
                      const n = addOns[a.id] ?? 0;
                      return (
                        <li key={a.id} className="flex items-center justify-between gap-4 py-3">
                          <div className="min-w-0">
                            <p className="font-medium">{a.name}</p>
                            <p className="text-sm text-ink/70">{inr(a.pricePaise)} {PRICE_TYPE[a.priceType]}{a.description && !/placeholder/i.test(a.description) ? ` · ${a.description}` : ""}</p>
                          </div>
                          {n === 0 ? (
                            <button type="button" onClick={() => setAddOns((s) => ({ ...s, [a.id]: 1 }))} className="btn btn-outline shrink-0 px-4 py-2 text-sm">Add</button>
                          ) : (
                            <div className="flex shrink-0 items-center gap-2">
                              <button type="button" aria-label={`Remove one ${a.name}`} onClick={() => setAddOns((s) => ({ ...s, [a.id]: n - 1 }))} className="grid size-9 place-items-center rounded-full border border-ink/25">{n === 1 ? <X className="size-4" aria-hidden /> : <Minus className="size-4" aria-hidden />}</button>
                              <output className="w-5 text-center tabular-nums">{n}</output>
                              <button type="button" aria-label={`Add another ${a.name}`} disabled={n >= 20} onClick={() => setAddOns((s) => ({ ...s, [a.id]: n + 1 }))} className="grid size-9 place-items-center rounded-full border border-ink/25 disabled:opacity-35"><Plus className="size-4" aria-hidden /></button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
              ) : null}
              <form className="mt-8 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setPromo(promoInput.trim().toUpperCase()); }}>
                <label><span className={labelCls}>Promo code</span><input value={promoInput} onChange={(e) => setPromoInput(e.target.value)} className={cn(field, "w-44 uppercase")} autoCapitalize="characters" /></label>
                <button className="btn btn-outline px-4">Apply</button>
                {shown?.quote.promo ? <p className={cn("w-full text-sm", shown.quote.promo.applied ? "text-field" : "text-[#b3261e]")}>{shown.quote.promo.applied ? `${shown.quote.promo.code} applied: you save ${inr(shown.quote.promo.discountPaise)}` : shown.quote.promo.reason}</p> : null}
              </form>
              {live && !live.quote.bookable ? <p role="alert" className="mt-4 rounded-md bg-marigold/25 p-3">{live.quote.restrictions.join(". ")}</p> : null}
              {quoteError?.key === quoteKey ? <p role="alert" className="mt-4 text-[#b3261e]">{quoteError.msg}</p> : null}
            </section>
          ) : null}

          {step === 3 ? (
            <section aria-labelledby="s3">
              <h2 id="s3" className="font-display text-3xl sm:text-4xl">Who&apos;s booking?</h2>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <label className="sm:col-span-2"><span className={labelCls}>Full name</span><input className={field} autoComplete="name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
                <div className="sm:col-span-2">
                  <label htmlFor="phone" className={labelCls}>Mobile number</label>
                  <div className="flex gap-2">
                    <input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98200 00000" className={field} value={d.phone} disabled={phoneVerified}
                      onChange={(e) => { setD({ ...d, phone: e.target.value }); setOtp({ state: "idle", code: "" }); }} />
                    {phoneVerified ? (
                      <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-field/10 px-3 text-sm font-medium text-field"><ShieldCheck className="size-4" aria-hidden /> Verified</span>
                    ) : (
                      <button type="button" disabled={!otpEnabled || d.phone.replace(/\D/g, "").length < 10 || otp.state === "sending"} onClick={sendCode} className="shrink-0 rounded-md bg-ink px-4 text-sm font-medium text-ivory disabled:opacity-50">
                        {otp.state === "sending" ? "Sending…" : otp.state === "sent" || otp.state === "verifying" ? "Resend" : L("book.sendCode")}
                      </button>
                    )}
                  </div>
                  {!otpEnabled ? <p className="mt-1.5 text-sm text-[#8a4b00]">Phone verification isn&apos;t switched on yet{contactHref ? <>; <a href={contactHref} className="underline">message us to book</a></> : null}.</p> : null}
                  {otp.state === "sent" || otp.state === "verifying" ? (
                    <div className="mt-3 flex items-end gap-2">
                      <label className="flex-1"><span className={labelCls}>6-digit code sent by SMS</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={cn(field, "tracking-[0.3em]")} value={otp.code} onChange={(e) => setOtp({ ...otp, code: e.target.value.replace(/\D/g, "") })} /></label>
                      <button type="button" disabled={otp.code.length !== 6 || otp.state === "verifying"} onClick={verifyCode} className="rounded-md bg-field px-4 py-2.5 font-medium text-ivory disabled:opacity-50">{otp.state === "verifying" ? "Checking…" : L("book.verify")}</button>
                    </div>
                  ) : null}
                  {otp.error ? <p role="alert" className="mt-1.5 text-sm text-[#b3261e]">{otp.error}</p> : null}
                </div>
                <label className="sm:col-span-2"><span className={labelCls}>Email</span><input type="email" autoComplete="email" className={field} value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /><span className="mt-1 block text-sm text-ink/65">For your confirmation and invoice.</span></label>
                <label><span className={labelCls}>Occasion</span><select className={field} value={d.occasion} onChange={(e) => setD({ ...d, occasion: e.target.value })}>{OCCASIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
                <label><span className={labelCls}>Expected arrival</span><input type="time" className={field} value={d.eta} onChange={(e) => setD({ ...d, eta: e.target.value })} /></label>
                <label className="sm:col-span-2"><span className={labelCls}>Special requests (optional)</span><textarea rows={3} maxLength={1000} className={field} value={d.requests} onChange={(e) => setD({ ...d, requests: e.target.value })} placeholder="Cake for a birthday, an early check-in, a quiet corner…" /></label>
              </div>

              <div className="mt-6 rounded-lg border border-ink/15 bg-white/50 p-4">
                <label className="flex items-center justify-between gap-4">
                  <span><span className="block font-medium">GST invoice for a business</span><span className="text-sm text-ink/70">Optional. Your company name and GSTIN go on the invoice.</span></span>
                  <input type="checkbox" role="switch" className="size-5 accent-field" checked={d.gst} onChange={(e) => setD({ ...d, gst: e.target.checked })} />
                </label>
                {d.gst ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label><span className={labelCls}>Business name</span><input className={field} value={d.billingName} onChange={(e) => setD({ ...d, billingName: e.target.value })} /></label>
                    <label><span className={labelCls}>GSTIN</span><input className={cn(field, "uppercase")} maxLength={15} value={d.gstin} onChange={(e) => setD({ ...d, gstin: e.target.value })} /></label>
                    <label className="sm:col-span-2"><span className={labelCls}>Billing address</span><textarea rows={2} className={field} value={d.billingAddress} onChange={(e) => setD({ ...d, billingAddress: e.target.value })} /></label>
                  </div>
                ) : null}
              </div>

              <div className="mt-6 space-y-2">
                {[extras.policies.houseRules, extras.policies.cancellation].filter(Boolean).map((p) => (
                  <details key={p!.title} className="group rounded-lg border border-ink/15 bg-white/50">
                    <summary className="flex cursor-pointer list-none items-center justify-between p-4 font-medium">
                      {p!.title}{p!.status !== "APPROVED" ? <span className="ml-2 text-xs font-normal text-ink/60">(being finalised)</span> : null}
                      <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="whitespace-pre-line px-4 pb-4 text-[15px] text-ink/80">{p!.body}</div>
                  </details>
                ))}
                <label className="flex items-start gap-3 pt-2">
                  <input type="checkbox" className="mt-1 size-5 shrink-0 accent-field" checked={d.accept} onChange={(e) => setD({ ...d, accept: e.target.checked })} />
                  <span>I accept the <Link href="/house-rules" target="_blank" className="underline">house rules</Link>, the <Link href="/cancellation-policy" target="_blank" className="underline">cancellation policy</Link> and the <Link href="/terms" target="_blank" className="underline">terms</Link>, and agree that FarmFete uses my details for this booking as the <Link href="/privacy" target="_blank" className="underline">Privacy Policy</Link> describes.</span>
                </label>
              </div>
              {detailsError ? <p role="alert" className="mt-4 rounded-md bg-marigold/25 p-3">{detailsError}</p> : null}
            </section>
          ) : null}

          {step === 4 ? (
            <section aria-labelledby="s4">
              <h2 id="s4" className="font-display text-3xl sm:text-4xl">How would you like to pay?</h2>
              <div role="radiogroup" aria-label="Payment" className="mt-6 grid gap-3">
                {extras.advancePercent > 0 && advancePaise && total ? (
                  <label className={cn("flex cursor-pointer gap-3 rounded-lg border p-4", plan === "ADVANCE" ? "border-field bg-field/5" : "border-ink/15 bg-white/50")}>
                    <input type="radio" name="plan" className="mt-1 accent-field" checked={plan === "ADVANCE"} onChange={() => setPlan("ADVANCE")} disabled={pay.state !== "idle" && pay.state !== "released"} />
                    <span className="flex-1">
                      <span className="flex items-baseline justify-between gap-3"><span className="font-medium">{L("book.payAdvance", { percent: extras.advancePercent })}</span><span className="text-lg font-semibold tabular-nums">{inr(advancePaise)}</span></span>
                      <span className="mt-1 block text-sm text-ink/70">The rest, {inr(total - advancePaise)}, is due before you arrive. We&apos;ll send a payment link a week ahead.</span>
                    </span>
                  </label>
                ) : null}
                {total ? (
                  <label className={cn("flex cursor-pointer gap-3 rounded-lg border p-4", plan === "FULL" ? "border-field bg-field/5" : "border-ink/15 bg-white/50")}>
                    <input type="radio" name="plan" className="mt-1 accent-field" checked={plan === "FULL"} onChange={() => setPlan("FULL")} disabled={pay.state !== "idle" && pay.state !== "released"} />
                    <span className="flex-1">
                      <span className="flex items-baseline justify-between gap-3"><span className="font-medium">{L("book.payFull")}</span><span className="text-lg font-semibold tabular-nums">{inr(total)}</span></span>
                      <span className="mt-1 block text-sm text-ink/70">Nothing more to pay before you arrive.</span>
                    </span>
                  </label>
                ) : null}
              </div>
              <p className="mt-4 text-sm text-ink/75">UPI, cards and netbanking through Razorpay. When you continue we hold the dates for {extras.holdMinutes} minutes while you pay; your booking is confirmed the moment the payment reaches us.</p>
              {secondsLeft !== null && (pay.state === "open" || pay.state === "confirming") ? (
                <p role="status" className="mt-4 rounded-md bg-haze/50 p-3">
                  {pay.state === "confirming" ? "Payment received — confirming your booking…" : secondsLeft > 0 ? <>Dates held for you: <span className="font-semibold tabular-nums">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}</span></> : "The hold has ended. If you've paid, we'll still confirm it if the dates are free."}
                </p>
              ) : null}
              {pay.error ? <p role="alert" className="mt-4 rounded-md bg-marigold/25 p-3">{pay.error}</p> : null}
              {shown?.quote.taxProvisional ? <p className="mt-4 text-sm text-ink/70">GST shown is our current estimate; your invoice shows the final split.</p> : null}
            </section>
          ) : null}

          {primary ? (
            <div className="mt-8 hidden lg:block">
              <button type="button" disabled={primary.disabled} onClick={primary.onClick} className="btn btn-light px-8 py-3.5 text-lg disabled:opacity-50">{primary.label}</button>
            </div>
          ) : null}
        </div>

        <aside aria-label="Your booking" className="hidden lg:block">
          <div className="sticky top-24 rounded-lg bg-white/60 p-5 ring-1 ring-ink/10">
            {q ? (
              <>
                <p className="font-display text-2xl">{q.unitName}</p>
                <p className="mt-1 text-ink/75">{human(q.checkIn)} – {human(q.checkOut)} · {party.adults} adult{party.adults === 1 ? "" : "s"}{party.childAges.length ? `, ${party.childAges.length} child${party.childAges.length === 1 ? "" : "ren"}` : ""}{party.pets ? `, ${party.pets} pet${party.pets === 1 ? "" : "s"}` : ""}</p>
                <div className={cn("mt-4 transition-opacity", quoting && "opacity-50")} aria-busy={quoting}><Breakdown q={q} compact /></div>
                {step === 4 && plan === "ADVANCE" && advancePaise ? <p className="mt-3 flex justify-between text-field"><span>Due now</span><span className="font-semibold tabular-nums">{inr(advancePaise)}</span></p> : null}
              </>
            ) : (
              <p className="text-ink/70">Choose your dates and a home to see the price.</p>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile: the running total and the next action stay in reach */}
      {primary || q ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ink/15 bg-ivory/95 px-5 py-3 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center gap-4">
            <details className="min-w-0 flex-1">
              <summary className="cursor-pointer list-none">
                <span className="block text-xs text-ink/70">{step === 4 && plan === "ADVANCE" && advancePaise ? "Due now" : "Total incl. GST"}{quoting ? " · updating…" : ""}</span>
                <span className="text-xl font-semibold tabular-nums">{step === 4 && plan === "ADVANCE" && advancePaise ? inr(advancePaise) : total ? inr(total) : "—"}</span>
                {q ? <span className="ml-1 text-xs text-field underline">details</span> : null}
              </summary>
              {q ? <div className="absolute inset-x-0 bottom-full max-h-[60vh] overflow-y-auto border-t border-ink/15 bg-ivory p-5"><Breakdown q={q} compact /></div> : null}
            </details>
            {primary ? <button type="button" disabled={primary.disabled} onClick={primary.onClick} className="btn btn-light shrink-0 py-3 disabled:opacity-50">{primary.label}</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
