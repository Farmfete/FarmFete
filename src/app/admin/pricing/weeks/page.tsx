import Link from "next/link";
import { weekPlanner } from "@/server/pricing/admin";
import { addDays, formatDate } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { WeekForm } from "./week-form";

const money = (p: number) => formatINR(p, { decimals: 0 });
const span = (s: { min: number; max: number } | null) => (!s ? "—" : s.min === s.max ? money(s.min) : `${money(s.min)}–${money(s.max)}`);
const change = (c: { adjustType: string; adjustValue: number; minNights: number | null }) =>
  `${c.adjustType === "PERCENT" ? `${c.adjustValue > 0 ? "+" : ""}${c.adjustValue / 100}%` : c.adjustType === "AMOUNT" ? `${c.adjustValue >= 0 ? "+" : "−"}${money(Math.abs(c.adjustValue))} a night` : `${money(c.adjustValue)} a night`}${c.minNights && c.minNights > 1 ? ` · ${c.minNights}-night min` : ""}`;

// access: weekPlanner (pricing.read); changes post to applyWeekChange (pricing.manage, Owner)
export default async function WeekPlanner({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const d = await weekPlanner.page(one("unit") ?? null, one("from"));
  if (!d.unit) return <p className="text-sm text-muted-foreground">Add a home in Units first.</p>;
  const q = (unit: string, from: string) => `/admin/pricing/weeks?unit=${unit}&from=${from}`;
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Week by week</CardTitle>
          <CardDescription>
            Tick the weeks you want and set a change for them: a percentage, an amount per night, or a fixed nightly price. A week&apos;s change
            replaces any season or holiday on those nights for that villa. Demand rules (busy dates, last-minute, early bird) still apply on top,
            within the villa&apos;s floor and ceiling. Prices shown are per night before GST.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <nav aria-label="Villa" className="flex flex-wrap gap-2">
            {d.units.map((u) => (
              <Link key={u.id} href={q(u.id, d.from)} aria-current={u.id === d.unit!.id ? "page" : undefined}
                className={cn(buttonVariants({ size: "sm", variant: u.id === d.unit!.id ? "default" : "outline" }))}>{u.name}</Link>
            ))}
          </nav>
          {d.base ? (
            <p className="text-sm text-muted-foreground">
              {d.unit.name}: {money(d.base.weekday)} a night, Fri {money(d.base.fri ?? d.base.weekday)}, Sat {money(d.base.sat ?? d.base.weekday)}
              {d.base.floor ? ` · never below ${money(d.base.floor)}` : ""}{d.base.ceiling ? ` · never above ${money(d.base.ceiling)}` : ""}.{" "}
              <Link href="/admin/pricing/rates" className="underline">Change the base rates</Link>
            </p>
          ) : <p className="text-sm text-destructive">{d.unit.name} has no rate yet. <Link href="/admin/pricing/rates" className="underline">Set it in Rates</Link>.</p>}
        </CardContent>
      </Card>

      <WeekForm unitId={d.unit.id} unitName={d.unit.name} allUnitIds={d.units.map((u) => u.id)} villaCount={d.units.length}>
        <table className="w-full text-sm">
          <caption className="sr-only">Weeks for {d.unit.name}</caption>
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th scope="col" className="w-10 py-2 font-normal"><span className="sr-only">Choose</span></th>
              <th scope="col" className="py-2 font-normal">Week</th>
              <th scope="col" className="py-2 text-right font-normal">Sun–Thu nights</th>
              <th scope="col" className="py-2 text-right font-normal">Fri–Sat nights</th>
              <th scope="col" className="py-2 pl-4 font-normal">What applies</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.monday} className={cn("border-b last:border-0", r.change && "bg-primary/5")}>
                <td className="py-2"><input type="checkbox" name="monday" value={r.monday} aria-label={`Week of ${formatDate(r.monday)}`} className="size-4" disabled={r.past} /></td>
                <td className="py-2">{formatDate(r.monday)} – {formatDate(r.sunday)}</td>
                <td className="py-2 text-right tabular-nums">{span(r.weekdays)}</td>
                <td className="py-2 text-right tabular-nums">{span(r.weekend)}</td>
                <td className="py-2 pl-4">
                  <span className="flex flex-wrap gap-1">
                    {r.change ? <Badge>This week: {change(r.change)}</Badge> : null}
                    {r.seasons.map((s) => <Badge key={s} variant="outline">{s}</Badge>)}
                    {!r.change && !r.seasons.length ? <span className="text-muted-foreground">Base rates</span> : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </WeekForm>

      <div className="flex justify-between text-sm">
        <Link className="underline" href={q(d.unit.id, addDays(d.from, -7 * d.weeks))}>Earlier weeks</Link>
        <Link className="underline" href={q(d.unit.id, addDays(d.from, 7 * d.weeks))}>Later weeks</Link>
      </div>
    </div>
  );
}
