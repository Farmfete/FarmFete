import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, FileText } from "lucide-react";
import { Suspense } from "react";
import { dashboardExpenses, ownerDashboard, type DashboardExpenses } from "@/server/insights/dashboard";
import { formatDate, localDate } from "@/lib/format/dates";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { InsightChart, OccupancyStrip, VizStyles } from "@/components/insights/charts";
import { fmt, type Kind } from "@/lib/insights/format";
import { cn } from "@/lib/utils";

const money = (p: number | null | undefined) => fmt(p === null || p === undefined ? null : p / 100, "money");

function Delta({ now, then, kind, label }: { now: number | null; then: number | null; kind: Kind; label: string }) {
  if (now === null || then === null) return <span className="text-muted-foreground">{label} —</span>;
  const diff = kind === "pct" || kind === "rating" ? now - then : then ? ((now - then) / Math.abs(then)) * 100 : null;
  if (diff === null) return <span className="text-muted-foreground">{label} —</span>;
  const up = diff >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const text = kind === "pct" ? `${up ? "+" : ""}${diff.toFixed(1)} pts` : kind === "rating" ? `${up ? "+" : ""}${diff.toFixed(2)}` : `${up ? "+" : ""}${diff.toFixed(0)}%`;
  return <span className="inline-flex items-center gap-0.5 text-muted-foreground"><Icon className={cn("size-3.5", up ? "text-emerald-700" : "text-red-700")} aria-hidden />{text} <span className="sr-only">compared with</span>{label}</span>;
}

function Tile({ label, values, kind, sub }: { label: string; values: (number | null)[]; kind: Kind; sub?: string }) {
  const show = (v: number | null) => (kind === "money" ? money(v) : fmt(v, kind));
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{show(values[0])}</p>
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs"><Delta now={values[0]} then={values[1]} kind={kind} label="last month" /><Delta now={values[0]} then={values[2]} kind={kind} label="last year" /></p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/** A metric row across the three months. */
function Rows({ rows, heads }: { rows: { label: string; kind: Kind; values: (number | null)[] }[]; heads: string[] }) {
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-xs text-muted-foreground"><th className="py-1 text-left font-normal" />{heads.map((h) => <th key={h} scope="col" className="py-1 text-right font-normal">{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t">
            <th scope="row" className="py-1.5 text-left font-normal">{r.label}</th>
            {r.values.map((v, i) => <td key={i} className={cn("py-1.5 text-right tabular-nums", i > 0 && "text-muted-foreground")}>{r.kind === "money" ? money(v) : fmt(v, r.kind)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** This month's spending against last month: by category, by home, by person, waiting, biggest. */
async function Expenses() {
  return <ExpensesCard e={await dashboardExpenses.page()} />;
}
function ExpensesCard({ e }: { e: DashboardExpenses }) {
  const last = new Map(e.last.categories.map((c) => [c.id, c.paise]));
  const max = Math.max(1, ...e.this.categories.map((c) => c.paise));
  const change = e.last.totalPaise ? Math.round(((e.this.totalPaise - e.last.totalPaise) / e.last.totalPaise) * 100) : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Expenses this month</CardTitle>
        <CardDescription>From the books: approved spends, including caretaker and kitchen purchases. {e.this.pending.count ? <Link className="underline" href="/staff/approvals">{e.this.pending.count} waiting for approval ({money(e.this.pending.paise)})</Link> : "Nothing waiting for approval."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-[1.3fr_1fr]">
        <div className="space-y-3">
          <p className="flex items-baseline gap-3"><span className="text-3xl font-semibold tabular-nums">{money(e.this.totalPaise)}</span><span className="text-sm text-muted-foreground">so far · last month {money(e.last.totalPaise)}{change !== null ? ` (${change >= 0 ? "+" : ""}${change}%)` : ""}</span></p>
          {e.this.categories.length === 0 ? <p className="text-sm text-muted-foreground">No expenses in the books this month yet.</p> : (
            <table className="w-full text-sm">
              <caption className="sr-only">Expenses by category, this month and last month</caption>
              <thead><tr className="text-xs text-muted-foreground"><th scope="col" className="text-left font-normal">Category</th><th scope="col" className="w-2/5 font-normal"><span className="sr-only">Share</span></th><th scope="col" className="text-right font-normal">This month</th><th scope="col" className="text-right font-normal">Last month</th></tr></thead>
              <tbody>
                {e.this.categories.map((c) => (
                  <tr key={c.id} className="border-t">
                    <th scope="row" className="py-1.5 text-left font-normal">{c.name}</th>
                    <td className="px-2"><div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(2, (c.paise / max) * 100)}%` }} /></div></td>
                    <td className="text-right tabular-nums">{money(c.paise)}</td>
                    <td className="text-right tabular-nums text-muted-foreground">{money(last.get(c.id) ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="space-y-4 text-sm">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">By home</p>
            <ul className="divide-y">{e.this.homes.map((h) => <li key={h.id ?? "shared"} className="flex justify-between py-1"><span>{h.name}</span><span className="tabular-nums">{money(h.paise)}</span></li>)}</ul>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Spent by</p>
            <ul className="divide-y">{e.this.people.map((p) => <li key={p.id} className="flex justify-between py-1"><span>{p.name} <span className="text-muted-foreground">({p.count})</span></span><span className="tabular-nums">{money(p.paise)}</span></li>)}</ul>
          </div>
          {e.this.top.length ? (
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Biggest this month</p>
              <ul className="divide-y">{e.this.top.map((x) => <li key={x.id} className="flex justify-between gap-2 py-1"><span>{x.description} <span className="text-muted-foreground">· {x.categoryAccount.name} · {x.spentBy.displayName}</span></span><span className="tabular-nums">{money(x.totalPaise)}</span></li>)}</ul>
            </div>
          ) : null}
          <Link className="underline" href="/manager/accounts/expenses">All expenses</Link>
        </div>
      </CardContent>
    </Card>
  );
}

// access: ownerDashboard (books.read: the Owner)
export default async function OwnerDashboard() {
  const d = await ownerDashboard.page();
  const [t] = d.periods;
  const heads = d.periods.map((p) => p.label);
  const v = <K,>(f: (p: (typeof d.periods)[number]) => K) => d.periods.map(f);
  const name = (c: { firstName: string; lastName: string | null }) => [c.firstName, c.lastName].filter(Boolean).join(" ");
  const unreconciled = d.unreconciled.bankLines + d.unreconciled.receiptsToVerify + d.unreconciled.expensesToApprove;
  return (
    <div className="space-y-6">
      <VizStyles />
      <PageHeader title="Dashboard" subtitle={`${d.property} · ${formatDate(d.today)} · this month against last month and the same month last year`}>
        <div className="flex gap-2">
          <Link href="/admin/reports" className={buttonVariants({ size: "sm", variant: "outline" })}>Reports</Link>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a PDF from a route handler, not a page */}
          <a href="/admin/reports/monthly" className={buttonVariants({ size: "sm", variant: "outline" })}><FileText aria-hidden />Last month&apos;s report</a>
        </div>
      </PageHeader>

      <section aria-label="This month" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Revenue (recognised)" values={v((p) => p.pnl.revenuePaise)} kind="money" />
        <Tile label="Profit, month to date" values={v((p) => p.pnl.profitPaise)} kind="money" sub="From the P&L" />
        <Tile label="Occupancy" values={v((p) => p.bookings.occupancyPct)} kind="pct" sub={`${t.bookings.nightsSold} of ${t.bookings.availableNights} home-nights`} />
        <Tile label="Bookings confirmed" values={v((p) => p.bookings.confirmed)} kind="count" />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Funnel</CardTitle><CardDescription>Each step counted in its own month; conversion is each step against the one before</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <InsightChart chart={{ title: t.label, type: "hbar", x: "label", kind: "count", data: t.funnel.steps.map((s) => ({ label: `${s.label}${s.conversionPct !== null ? ` (${s.conversionPct}%)` : ""}`, count: s.count })), series: [{ key: "count", label: "Count" }] }} />
            <Rows heads={heads} rows={[
              ...t.funnel.steps.map((s, i) => ({ label: s.label, kind: "count" as Kind, values: v((p) => p.funnel.steps[i].count) })),
              { label: "Query → booking", kind: "pct", values: v((p) => (p.funnel.steps[1].count ? Math.round((p.funnel.steps[3].count / p.funnel.steps[1].count) * 1000) / 10 : null)) },
            ]} />
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">By source this month</summary>
              <table className="mt-2 w-full text-sm">
                <thead><tr className="text-xs text-muted-foreground"><th className="text-left font-normal">Source</th><th className="text-right font-normal">Visitors</th><th className="text-right font-normal">Queries</th><th className="text-right font-normal">Quotes</th><th className="text-right font-normal">Bookings</th><th className="text-right font-normal">Query → booking</th></tr></thead>
                <tbody>{t.funnel.byChannel.map((c) => <tr key={c.key} className="border-t"><td className="py-1">{c.label}</td><td className="text-right tabular-nums">{c.visitors || ""}</td><td className="text-right tabular-nums">{c.enquiries}</td><td className="text-right tabular-nums">{c.quotes}</td><td className="text-right tabular-nums">{c.bookings}</td><td className="text-right tabular-nums">{fmt(c.queryToBookingPct, "pct")}</td></tr>)}</tbody>
              </table>
            </details>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Bookings</CardTitle><CardDescription>Nights, occupancy, ADR and RevPAR count stays on those nights; homes, not the Entire Farm listing</CardDescription></CardHeader>
          <CardContent>
            <Rows heads={heads} rows={[
              { label: "Confirmed", kind: "count", values: v((p) => p.bookings.confirmed) },
              { label: "Nights sold", kind: "count", values: v((p) => p.bookings.nightsSold) },
              { label: "Occupancy", kind: "pct", values: v((p) => p.bookings.occupancyPct) },
              { label: "ADR (average a night)", kind: "money", values: v((p) => p.bookings.adrPaise) },
              { label: "RevPAR", kind: "money", values: v((p) => p.bookings.revparPaise) },
              { label: "Average lead time (days)", kind: "count", values: v((p) => p.bookings.avgLeadDays) },
              { label: "Cancellations", kind: "count", values: v((p) => p.bookings.cancellations) },
            ]} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Money</CardTitle><CardDescription>Revenue and profit from the books (accrual); collections are verified payments</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <Rows heads={heads} rows={[
              { label: "Revenue", kind: "money", values: v((p) => p.pnl.revenuePaise) },
              { label: "Collected from guests", kind: "money", values: v((p) => p.collections.collectedPaise) },
              { label: "Refunded", kind: "money", values: v((p) => p.collections.refundedPaise) },
              { label: "Profit", kind: "money", values: v((p) => p.pnl.profitPaise) },
            ]} />
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Now</p>
              <ul className="divide-y text-sm">
                {d.positions.money.map((a) => <li key={a.id} className="flex justify-between py-1"><span>{a.name}</span><span className="tabular-nums">{money(a.balancePaise)}</span></li>)}
                <li className="flex justify-between py-1 font-medium"><span>Cash, bank and Razorpay</span><span className="tabular-nums">{money(d.positions.moneyPaise)}</span></li>
                <li className="flex justify-between py-1"><Link className="underline-offset-4 hover:underline" href="/admin/reports/dues">Dues outstanding ({d.positions.duesBookings})</Link><span className="tabular-nums">{money(d.positions.duesPaise)}</span></li>
                <li className="flex justify-between py-1"><span>Refunds pending ({d.positions.refundsPending})</span><span className="tabular-nums">{money(d.positions.refundsPendingPaise)}</span></li>
                <li className="flex justify-between py-1"><span>Security deposits held</span><span className="tabular-nums">{money(d.positions.depositsHeldPaise)}</span></li>
              </ul>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Reviews</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Rows heads={heads} rows={[
              { label: "Reviews", kind: "count", values: v((p) => p.reviews.count) },
              { label: "Average rating", kind: "rating", values: v((p) => p.reviews.averageRating) },
              { label: "NPS", kind: "count", values: v((p) => p.reviews.nps) },
            ]} />
            {d.openLow.length ? (
              <div>
                <p className="mb-1 text-sm font-medium text-red-800">Low scores to follow up ({d.openLow.length})</p>
                <ul className="text-sm">{d.openLow.map((r) => <li key={r.id}><Link className="underline" href={`/manager/reviews/${r.id}`}>{r.rating}★ {r.authorDisplayName ?? "Guest"}</Link> <span className="text-muted-foreground">· {formatDate(localDate(r.reviewedAt))}{r.improvementTask?.dueAt ? ` · task due ${formatDate(localDate(r.improvementTask.dueAt))}` : ""}</span></li>)}</ul>
              </div>
            ) : <p className="text-sm text-muted-foreground">No low scores waiting for a follow-up.</p>}
            <ul className="divide-y text-sm">
              {d.latestReviews.map((r) => <li key={r.id} className="py-1.5"><Link href={`/manager/reviews/${r.id}`} className="font-medium underline-offset-4 hover:underline">{r.rating}★ {r.authorDisplayName ?? "Guest"}</Link> <span className="text-xs text-muted-foreground">{formatDate(localDate(r.reviewedAt))}</span>{r.body ? <p className="line-clamp-1 text-muted-foreground">{r.body}</p> : null}</li>)}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Suspense fallback={<Card><CardHeader><CardTitle>Expenses this month</CardTitle><CardDescription>Loading…</CardDescription></CardHeader><CardContent><div className="h-40 animate-pulse rounded-md bg-muted" /></CardContent></Card>}>
          <Expenses />
        </Suspense>

      <Card>
        <CardHeader><CardTitle>Today</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="text-sm font-medium">Arriving ({d.arrivals.length})</p>
            <ul className="text-sm">{d.arrivals.map((b) => <li key={b.code}><Link className="underline" href={`/manager/bookings/${b.code}`}>{b.code}</Link> {name(b.contact)} · {b.bookingUnits.map((u) => u.unit.name).join(", ")}{b.status === "CHECKED_IN" ? " · in" : ""}</li>)}</ul>
            <p className="mt-3 text-sm font-medium">Leaving ({d.departures.length})</p>
            <ul className="text-sm">{d.departures.map((b) => <li key={b.code}><Link className="underline" href={`/manager/bookings/${b.code}`}>{b.code}</Link> {name(b.contact)}{b.balanceDuePaise ? <span className="text-red-700"> · {money(b.balanceDuePaise)} due</span> : null}</li>)}</ul>
          </div>
          <ul className="space-y-2 text-sm">
            <li><span className="text-2xl font-semibold tabular-nums">{d.unacked}</span> staff alerts not acknowledged</li>
            <li><span className="text-2xl font-semibold tabular-nums">{d.preArrival}</span> pre-arrival forms waiting</li>
          </ul>
          <ul className="space-y-1 text-sm">
            <li><span className="text-2xl font-semibold tabular-nums">{unreconciled}</span> items to reconcile</li>
            <li className="text-muted-foreground"><Link className="underline" href="/manager/accounts/reconcile">{d.unreconciled.bankLines} bank lines</Link> · <Link className="underline" href="/staff/approvals">{d.unreconciled.receiptsToVerify} payments to verify</Link> · <Link className="underline" href="/manager/accounts/expenses">{d.unreconciled.expensesToApprove} expenses to approve</Link></li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Next 30 days</CardTitle>
          <CardDescription>{fmt(d.next30.occupancyPct, "pct")} of home-nights taken · {money(d.next30.bookedPaise)} on the books (bill lines before GST)</CardDescription>
        </CardHeader>
        <CardContent><OccupancyStrip days={d.next30.days} /></CardContent>
      </Card>
    </div>
  );
}
