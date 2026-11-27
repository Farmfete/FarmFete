import Link from "next/link";
import { reviewAnalytics, SOURCES, type Source } from "@/server/reviews/admin";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReviewTabs } from "@/components/reviews/bits";
import { cn } from "@/lib/utils";

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const monthLabel = (m: string) => MONTH.format(new Date(`${m}-01T00:00:00Z`));

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/** A horizontal meter out of `max`; one hue, the value in ink beside it. */
function Meter({ label, value, max, sub }: { label: string; value: number | null; max: number; sub?: string }) {
  return (
    <div className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-3 text-sm" title={value === null ? `${label}: no ratings` : `${label}: ${value} of ${max}${sub ? ` (${sub})` : ""}`}>
      <span className="truncate">{label}</span>
      <span className="h-2.5 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${value === null ? 0 : (value / max) * 100}%` }} /></span>
      <span className="text-right tabular-nums">{value ?? "—"}</span>
    </div>
  );
}

// access: reviewAnalytics (review.read)
export default async function ReviewAnalytics({ searchParams }: PageProps<"/manager/reviews/analytics">) {
  const sp = await searchParams;
  const months = [6, 12, 24].includes(Number(sp.months)) ? Number(sp.months) : 12;
  const source = typeof sp.source === "string" && sp.source in SOURCES ? (sp.source as Source) : undefined;
  const a = await reviewAnalytics.page(months, source);
  const q = (patch: Record<string, string>) => `/manager/reviews/analytics?${new URLSearchParams({ months: String(months), ...(source ? { source } : {}), ...patch })}`;
  const chip = (on: boolean) => cn("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted");
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Reviews" subtitle={`Last ${months} months${source ? `, ${SOURCES[source]} only` : ""}`} />
      <ReviewTabs current="/manager/reviews/analytics" />
      <div className="flex flex-wrap gap-1">
        {[6, 12, 24].map((m) => <Link key={m} href={q({ months: String(m) })} className={chip(m === months)}>{m} months</Link>)}
        <span className="mx-2 w-px bg-border" aria-hidden />
        <Link href={`/manager/reviews/analytics?months=${months}`} className={chip(!source)}>All sources</Link>
        {Object.entries(SOURCES).map(([k, l]) => <Link key={k} href={q({ source: k })} className={chip(source === k)}>{l}</Link>)}
      </div>
      {a.count === 0 ? <EmptyState>No reviews in this period.</EmptyState> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Average rating" value={a.average ? `${a.average}★` : "—"} sub={`${a.count} reviews`} />
            <Tile label="NPS" value={a.nps ? a.nps.score : "—"} sub={a.nps ? `${a.nps.promoters} promoters, ${a.nps.passives} passive, ${a.nps.detractors} detractors` : "From our own review form"} />
            <Tile label="Guests who reviewed" value={a.responses.guestResponseRate !== null ? `${a.responses.guestResponseRate}%` : "—"} sub={`${a.responses.reviewed} of ${a.responses.requested} asked`} />
            <Tile label="Reviews replied to" value={a.responses.replyRate !== null ? `${a.responses.replyRate}%` : "—"} sub={`${a.responses.lowResolved} of ${a.responses.lowScores} low scores handled`} />
          </div>

          <Card>
            <CardHeader><CardTitle>Average rating by month</CardTitle><CardDescription>Bar height is the month&apos;s average out of 5; hover for the count.</CardDescription></CardHeader>
            <CardContent>
              <figure>
                <div className="flex h-44 items-end gap-1.5 border-b border-border/70" role="img" aria-label={`Average rating by month: ${a.trend.map((t) => `${monthLabel(t.month)} ${t.average}`).join(", ")}`}>
                  {a.trend.map((t) => (
                    <div key={t.month} className="group relative flex h-full flex-1 flex-col justify-end" title={`${monthLabel(t.month)}: ${t.average}★ from ${t.count} review${t.count === 1 ? "" : "s"}`}>
                      <span className="mb-1 text-center text-xs tabular-nums text-muted-foreground opacity-0 group-hover:opacity-100">{t.average}</span>
                      <span className="mx-auto w-full max-w-10 rounded-t bg-primary" style={{ height: `${((t.average ?? 0) / 5) * 85}%` }} />
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex gap-1.5">{a.trend.map((t) => <span key={t.month} className="flex-1 text-center text-xs text-muted-foreground">{monthLabel(t.month)}</span>)}</div>
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Table, by source</summary>
                  <Table>
                    <TableHeader><TableRow><TableHead>Month</TableHead><TableHead>Reviews</TableHead><TableHead>All</TableHead>{a.bySource.map((s) => <TableHead key={s.source}>{s.label}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>{a.trend.map((t) => <TableRow key={t.month}><TableCell>{monthLabel(t.month)}</TableCell><TableCell className="tabular-nums">{t.count}</TableCell><TableCell className="tabular-nums">{t.average}</TableCell>{a.bySource.map((s) => <TableCell key={s.source} className="tabular-nums">{t.bySource[s.source] ?? "—"}</TableCell>)}</TableRow>)}</TableBody>
                  </Table>
                </details>
              </figure>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>By category</CardTitle><CardDescription>Out of 5, where guests rated it.</CardDescription></CardHeader>
              <CardContent className="space-y-2.5">{a.categories.map((c) => <Meter key={c.key} label={c.label} value={c.average} max={5} sub={`${c.count} ratings`} />)}</CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>By source and home</CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                {a.bySource.map((s) => <Meter key={s.source} label={`${s.label} (${s.count})`} value={s.average} max={5} />)}
                {a.units.length ? <hr className="my-2" /> : null}
                {a.units.map((u) => <Meter key={u.name} label={`${u.name} (${u.count})`} value={u.average} max={5} />)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Most-mentioned issues</CardTitle><CardDescription>From the tags on reviews.</CardDescription></CardHeader>
              <CardContent>
                {a.tags.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {a.tags.map((t) => <li key={t.tag} className="flex justify-between gap-3"><Link className="underline-offset-4 hover:underline" href={`/manager/reviews?tag=${encodeURIComponent(t.tag)}`}>{t.tag}</Link><span className="tabular-nums text-muted-foreground">{t.count}</span></li>)}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No reviews tagged yet. Tag issues on each review to see patterns here.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Rating by staff on duty</CardTitle><CardDescription>Everyone who checked the guest in or out, or worked the stay&apos;s tasks or shifts.</CardDescription></CardHeader>
              <CardContent>
                {a.staff.length ? (
                  <Table>
                    <TableHeader><TableRow><TableHead>Staff</TableHead><TableHead className="text-right">Reviews</TableHead><TableHead className="text-right">Average</TableHead></TableRow></TableHeader>
                    <TableBody>{a.staff.map((s) => <TableRow key={s.membershipId}><TableCell>{s.name}</TableCell><TableCell className="text-right tabular-nums">{s.reviews}</TableCell><TableCell className="text-right tabular-nums">{s.average}★</TableCell></TableRow>)}</TableBody>
                  </Table>
                ) : <p className="text-sm text-muted-foreground">No reviews linked to staff yet.</p>}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
