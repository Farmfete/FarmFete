import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { pricingCalendar, pricingSetup, type HeatCell } from "@/server/pricing/admin";
import { addDays, assertDate, todayLocal } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { ActionForm, Checkbox, Field, Select } from "@/components/forms/form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { currentActor } from "@/lib/access/guard";
import { cn } from "@/lib/utils";
import { bulkAction } from "./actions";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const k = (p: number) => (p >= 100_000_00 ? `${(p / 100_000_00).toFixed(1)}L` : `${(p / 100_000).toFixed(p % 100_000 === 0 ? 0 : 1)}k`);

/** Heat by how far tonight's rate sits from the unit's base rate. */
const BANDS = [
  { max: 0.9, cls: "bg-sky-100 text-sky-950 dark:bg-sky-900 dark:text-sky-50", label: "10%+ below base" },
  { max: 1.05, cls: "bg-background", label: "around base" },
  { max: 1.2, cls: "bg-amber-100 text-amber-950 dark:bg-amber-900/70 dark:text-amber-50", label: "5–20% above" },
  { max: 1.4, cls: "bg-orange-200 text-orange-950 dark:bg-orange-800 dark:text-orange-50", label: "20–40% above" },
  { max: Infinity, cls: "bg-red-300 text-red-950 dark:bg-red-800 dark:text-red-50", label: "40%+ above" },
];
const band = (c: HeatCell) => (c.ratePaise && c.basePaise ? BANDS.find((b) => c.ratePaise! / c.basePaise! < b.max)! : null);

// access: pricingCalendar (pricing.read); bulk edit posts to bulkEditRates (pricing.manage)
export default async function PricingCalendar({ searchParams }: PageProps<"/admin/pricing">) {
  const sp = await searchParams;
  const today = todayLocal();
  let month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? `${sp.month}-01` : `${today.slice(0, 7)}-01`;
  try { assertDate(month); } catch { month = `${today.slice(0, 7)}-01`; }
  const channel = (["DIRECT", "OTA", "CORPORATE"].includes(String(sp.channel)) ? sp.channel : "DIRECT") as "DIRECT";
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const days = Math.round((Date.parse(`${next}-01`) - Date.parse(month)) / 86_400_000);
  const cal = await pricingCalendar.page({ from: month, days, channel });
  const setup = await pricingSetup.page();
  const actor = await currentActor();
  const canEdit = actor.kind === "staff" && actor.permissions.has("pricing.manage");
  const link = (q: Record<string, string>) => `/admin/pricing?${new URLSearchParams({ month: month.slice(0, 7), channel, ...q })}`;
  const btn = buttonVariants({ variant: "outline", size: "sm" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{MONTH.format(new Date(`${month}T00:00:00Z`))}</h1>
          <p className="text-sm text-muted-foreground">Tonight&apos;s rate for a 1-night stay, base occupancy, before GST. Tap a night to see the full quote.</p>
        </div>
        <nav className="flex flex-wrap items-center gap-2" aria-label="Month and channel">
          <Link href={link({ month: prev })} className={btn} aria-label="Previous month"><ChevronLeft aria-hidden /></Link>
          <Link href={link({ month: today.slice(0, 7) })} className={btn}>This month</Link>
          <Link href={link({ month: next })} className={btn} aria-label="Next month"><ChevronRight aria-hidden /></Link>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          {(["DIRECT", "OTA", "CORPORATE"] as const).map((c) => (
            <Link key={c} href={link({ channel: c })} aria-current={channel === c ? "page" : undefined} className={cn(btn, channel === c && "bg-accent")}>{c === "DIRECT" ? "Direct" : c === "OTA" ? "OTA" : "Corporate"}</Link>
          ))}
        </nav>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
        {BANDS.map((b) => <li key={b.label} className="flex items-center gap-1.5"><span className={cn("inline-block size-3 rounded-sm border", b.cls)} aria-hidden />{b.label}</li>)}
        <li>✎ owner&apos;s rate · ● season/holiday · 2N minimum stay · ⛔ no check-in</li>
      </ul>

      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-max min-w-full border-collapse text-xs">
          <caption className="sr-only">Nightly rate by unit and date</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-36 border-b bg-card px-3 py-2 text-left font-medium">Unit</th>
              {cal.dates.map((d) => {
                const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                return (
                  <th key={d} scope="col" className={cn("border-b border-l px-0.5 py-1 text-center font-normal", (wd === 0 || wd === 6) && "bg-muted/60", d === today && "bg-primary/10 text-primary")}>
                    <span className="block text-[10px] text-muted-foreground">{WD[wd].slice(0, 2)}</span>
                    <span className="block font-medium">{Number(d.slice(8))}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {cal.rows.map((r) => (
              <tr key={r.unitId}>
                <th scope="row" className={cn("sticky left-0 z-10 border-b bg-card px-3 py-1.5 text-left font-medium", r.parentUnitId && "pl-6 font-normal")}>
                  {r.name}
                  <span className="block text-[10px] font-normal text-muted-foreground">{r.basePaise ? `base ${formatINR(r.basePaise)}` : "no rate set"}</span>
                </th>
                {r.cells.map((c) => {
                  const b = band(c);
                  const label = `${r.name}, ${c.date}: ${c.ratePaise ? formatINR(c.ratePaise) : "no rate"}${c.season ? `, ${c.season}` : ""}${c.override ? `, owner's rate (${c.override})` : ""}${c.minNights > 1 ? `, ${c.minNights}-night minimum` : ""}${c.closedToArrival ? ", no check-in" : ""}`;
                  const href = `/admin/pricing/quote?${new URLSearchParams({ unit: r.unitId, checkIn: c.date, checkOut: addDays(c.date, Math.max(1, c.minNights)), channel })}`;
                  return (
                    <td key={c.date} title={label} className={cn("h-10 w-14 min-w-14 border-b border-l p-0 text-center", b?.cls, c.date < today && "opacity-50")}>
                      <Link href={href} aria-label={label} className="block h-full px-0.5 py-1 leading-tight outline-none hover:ring-2 hover:ring-ring/40 focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="block font-medium tabular-nums">{c.ratePaise ? k(c.ratePaise) : "—"}</span>
                        <span className="block text-[9px] text-muted-foreground">
                          {c.override ? "✎" : ""}{c.season ? "●" : ""}{c.minNights > 1 ? `${c.minNights}N` : ""}{c.closedToArrival ? "⛔" : ""}
                        </span>
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bulk edit a date range</CardTitle>
            <CardDescription>
              Sets the owner&apos;s nightly rate (replaces base, weekday and season for those nights; channel, occupancy, lead-time and length-of-stay rules still apply).
              New rates must sit within each unit&apos;s floor and ceiling. Holds and bookings already made keep their price.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={bulkAction} submitLabel="Apply" pendingLabel="Applying…">
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">Units</legend>
                <div className="grid gap-1 sm:grid-cols-4">
                  {setup.units.filter((u) => u.isActive).map((u) => <Checkbox key={u.id} name="unitIds" value={u.id} label={u.name} />)}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="firstNight" label="First night" type="date" defaultValue={month < today ? today : month} required />
                <Field name="lastNight" label="Last night" type="date" defaultValue={addDays(month < today ? today : month, 6)} required />
              </div>
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">Only on (leave all unticked for every night)</legend>
                <div className="flex flex-wrap gap-3">{WD.map((d, i) => <Checkbox key={d} name="weekdays" value={String(i)} label={d} />)}</div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Select name="action" label="Change" options={[{ value: "set", label: "Set nightly rate to ₹" }, { value: "percent", label: "Adjust current rate by %" }, { value: "clear", label: "Remove owner's rates (back to rules)" }]} />
                <Field name="value" label="Amount" placeholder="9500 or -10" hint="₹ for a set rate, % for an adjustment; ignored when removing" />
              </div>
              <Field name="reason" label="Reason" placeholder="e.g. Wedding block for the Mehta family" hint="Required: every manual rate change is recorded with its reason." required />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
