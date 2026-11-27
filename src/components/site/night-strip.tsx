"use client";

import Link from "next/link";
import { Minus, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { t } from "@/lib/content/labels";

export type NightInfo = { date: string; freeHomes: number; totalHomes: number; wholeFarmFree: boolean; fromPaise: number | null };
type Result = { unitId: string; name: string; kind: string; maxOccupancy: number; available: boolean; nights?: number; subtotalPaise?: number; taxPaise?: number; totalPaise?: number; perNightPaise?: number; note?: string | null };

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (d: string) => { const x = new Date(`${d}T00:00:00Z`); return { wd: WD[x.getUTCDay()], day: x.getUTCDate(), mon: MON[x.getUTCMonth()] }; };
const addDay = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const k = (p: number) => (p >= 100_000 ? `₹${(p / 100_000).toFixed(p % 100_000 ? 1 : 0)}k` : `₹${Math.round(p / 100)}`);
const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;
const human = (d: string) => { const p = parts(d); return `${p.wd} ${p.day} ${p.mon}`; };

/**
 * The next 30 nights as a strip. Dots = homes still free that night. Tap a first night, then a
 * last night; the homes available for the whole stay appear below with their total price.
 */
export function NightStrip({ nights, heading, hint, labels }: { nights: NightInfo[] | null; heading: string; hint: string; labels: Record<string, string> }) {
  const [first, setFirst] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [adults, setAdults] = useState(2);
  const [childAges, setChildAges] = useState<number[]>([]);
  const [fetched, setFetched] = useState<{ q: string; units: Result[] } | null>(null);
  const [failedQ, setFailedQ] = useState<string | null>(null);
  const checkOut = first ? addDay(last ?? first, 1) : null;

  const pick = (d: string) => {
    if (!first || last || d < first) { setFirst(d); setLast(null); return; }
    if (d === first) { setLast(d); return; }
    setLast(d);
  };
  const inRange = (d: string) => !!first && d >= first && d <= (last ?? first);

  const query = useMemo(() => (first && last ? new URLSearchParams({ checkIn: first, checkOut: checkOut!, guests: String(adults), childAges: childAges.join(",") }).toString() : null), [first, last, checkOut, adults, childAges]);

  // Results belong to the query that fetched them; anything else is derived (no state set in the effect body).
  const results = query && fetched?.q === query ? fetched.units : null;
  const shownResults = results ?? (query ? fetched?.units ?? null : null);
  const state: "idle" | "loading" | "error" = !query ? "idle" : failedQ === query ? "error" : results ? "idle" : "loading";
  useEffect(() => {
    if (!query) return;
    const ctl = new AbortController();
    fetch(`/api/availability?${query}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (j.error) throw new Error(j.error);
        setFetched({ q: query, units: j.units });
        track("select_dates", { check_in: first, check_out: checkOut, adults });
      })
      .catch((e) => { if (e.name !== "AbortError") setFailedQ(query); });
    return () => ctl.abort();
  }, [query, first, checkOut, adults]);

  const book = (r: Result) => `/book?${new URLSearchParams({ unit: r.unitId, checkIn: first!, checkOut: checkOut!, adults: String(adults), children: childAges.join(",") })}`;
  const free = shownResults?.filter((r) => r.available) ?? [];
  const taken = shownResults?.filter((r) => !r.available) ?? [];

  return (
    <section id="nights" aria-labelledby="nights-h" className="scroll-mt-4 bg-ink text-ivory">
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <div>
            <h2 id="nights-h" className="text-3xl sm:text-4xl">{heading}</h2>
            <p className="mt-2 max-w-xl text-ivory/70">{hint}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm" role="group" aria-label="Guests">
            <Stepper label="Adults" value={adults} min={1} max={20} onChange={setAdults} />
            <div className="flex flex-wrap items-center gap-2">
              {childAges.map((age, i) => (
                <span key={i} className="flex items-center gap-1 rounded-full border border-ivory/25 py-1 pl-3 pr-1">
                  <label className="sr-only" htmlFor={`age-${i}`}>Age of child {i + 1}</label>
                  <select id={`age-${i}`} value={age} onChange={(e) => setChildAges(childAges.map((a, j) => (j === i ? Number(e.target.value) : a)))} className="bg-transparent text-ivory [&>option]:text-ink">
                    {Array.from({ length: 18 }, (_, a) => <option key={a} value={a}>{a === 0 ? "Under 1" : `${a} yrs`}</option>)}
                  </select>
                  <button type="button" onClick={() => setChildAges(childAges.filter((_, j) => j !== i))} aria-label={`Remove child ${i + 1}`} className="grid size-6 place-items-center rounded-full hover:bg-ivory/10"><X className="size-3.5" aria-hidden /></button>
                </span>
              ))}
              {childAges.length < 8 ? <button type="button" onClick={() => setChildAges([...childAges, 6])} className="rounded-full border border-ivory/25 px-3 py-1.5 hover:bg-ivory/10">Add a child</button> : null}
            </div>
          </div>
        </div>

        <ol className="nights relative mt-8 flex gap-1.5 overflow-x-auto pb-3" aria-label="Upcoming nights" aria-busy={!nights}>
          {/* while the nights load, the same boxes hold the space (no layout shift) */}
          {!nights ? Array.from({ length: 30 }, (_, i) => <li key={i} className="h-36 w-[4.25rem] shrink-0 rounded-md bg-ivory/[0.06]" />) : null}
          {(nights ?? []).map((n, i) => {
            const p = parts(n.date);
            const full = n.freeHomes === 0 && !n.wholeFarmFree;
            const sel = inRange(n.date);
            const edge = n.date === first || n.date === (last ?? first);
            const showMonth = i === 0 || p.day === 1;
            return (
              <li key={n.date} className="shrink-0">
                <button
                  type="button"
                  onClick={() => pick(n.date)}
                  disabled={full && !first}
                  aria-pressed={sel}

                  className={cn(
                    "night-fill relative flex h-36 w-[4.25rem] flex-col items-center justify-between rounded-md px-1 py-2.5 text-center",
                    sel ? (edge ? "bg-marigold text-ink" : "bg-marigold/70 text-ink") : "bg-ivory/[0.06] hover:bg-ivory/[0.12]",
                    full && !sel && "opacity-40",
                  )}
                >
                  <span className="text-[11px] leading-none opacity-80">{showMonth ? p.mon : p.wd}</span>
                  <span className="font-display text-[2rem] leading-none">{p.day}</span>
                  <span className="flex gap-1" aria-hidden>
                    {Array.from({ length: n.totalHomes }, (_, d) => (
                      <span key={d} className={cn("size-1.5 rounded-full", d < n.freeHomes ? (sel ? "bg-ink" : "bg-marigold") : sel ? "border border-ink/50" : "border border-ivory/40")} />
                    ))}
                  </span>
                  <span className="text-[11px] leading-none tabular-nums">{full ? "Full" : n.fromPaise ? k(n.fromPaise) : "—"}</span>
                  <span className="sr-only">{`, ${human(n.date)}: ${full ? "fully booked" : `${n.freeHomes} of ${n.totalHomes} homes available${n.fromPaise ? `, from ${inr(n.fromPaise)}` : ""}`}`}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div aria-live="polite" className="mt-6 min-h-12">
          {!first ? null : !last ? (
            <p className="text-ivory/80">Arriving {human(first)}. Now tap your last night.</p>
          ) : state === "loading" && !shownResults ? (
            <p className="text-ivory/80">Checking {human(first)} to {human(checkOut!)}…</p>
          ) : state === "error" ? (
            <p className="text-marigold">We couldn&apos;t check those dates. Try again, or message us on WhatsApp.</p>
          ) : shownResults ? (
            <div className={cn("space-y-4", state === "loading" && "opacity-60")}>
              <p className="text-ivory/80">
                {human(first)} to {human(checkOut!)}: {free.length ? t(labels, "nights.available", { count: free.length, options: t(labels, free.length === 1 ? "nights.option" : "nights.options") }) : t(labels, "nights.none")}
              </p>
              <ul className="divide-y divide-ivory/15 border-y border-ivory/15">
                {free.map((r) => (
                  <li key={r.unitId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4">
                    <div>
                      <p className="font-display text-2xl">{r.name}</p>
                      <p className="text-sm text-ivory/70">{r.kind === "WHOLE_PROPERTY" ? "Every home, the lawns and the pool" : `Sleeps up to ${r.maxOccupancy}`}</p>
                    </div>
                    <div className="flex items-center gap-5">
                      <p className="text-right">
                        <span className="block text-xl tabular-nums">{inr(r.subtotalPaise!)}</span>
                        <span className="text-xs text-ivory/70">{r.nights} night{r.nights === 1 ? "" : "s"} · + {inr(r.taxPaise!)} GST</span>
                      </p>
                      <Link href={book(r)} className="btn btn-light">{t(labels, "cta.bookDates")}</Link>
                    </div>
                  </li>
                ))}
                {taken.map((r) => (
                  <li key={r.unitId} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-ivory/70">
                    <span>{r.name}</span>
                    <span className="text-sm">{r.note ?? "Not available on all these nights"}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <span className="flex items-center gap-1 rounded-full border border-ivory/25 p-1">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Fewer ${label.toLowerCase()}`} className="grid size-7 place-items-center rounded-full hover:bg-ivory/10 disabled:opacity-30"><Minus className="size-3.5" aria-hidden /></button>
      <span className="min-w-[5.5rem] text-center" aria-live="polite">{value} {value === 1 ? label.toLowerCase().replace(/s$/, "") : label.toLowerCase()}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More ${label.toLowerCase()}`} className="grid size-7 place-items-center rounded-full hover:bg-ivory/10 disabled:opacity-30"><Plus className="size-3.5" aria-hidden /></button>
    </span>
  );
}
