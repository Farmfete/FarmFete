import { CircleAlert, Info } from "lucide-react";
import type { Quote } from "@/lib/pricing/engine";
import { formatINR } from "@/lib/format/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const inr = (p: number) => formatINR(p);
const rate = (bp: number) => `${bp / 100}%`;
const LAYER = (l: number | "channel") => (l === "channel" ? "Channel" : l === 0 ? "Manual" : `Layer ${l}`);

/** Totals, line-by-line breakdown, GST, and every rule that changed the price. */
export function QuoteBreakdown({ q, title = "Price", frozen }: { q: Pick<Quote, "lines" | "subtotalPaise" | "discountPaise" | "taxPaise" | "totalPaise" | "taxes" | "taxProvisional"> & Partial<Quote>; title?: string; frozen?: boolean }) {
  return (
    <div className="space-y-4">
      {q.restrictions?.length ? (
        <div role="alert" className={cn("flex gap-2 rounded-md border p-3 text-sm", q.overridden ? "border-amber-500/50 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-50" : "border-destructive/40 bg-destructive/5 text-destructive")}>
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">{q.overridden ? "Stay rule overridden" : "Can't be booked as is"}</p>
            <ul className="list-disc pl-4">{q.restrictions.map((r) => <li key={r.code + r.rule}>{r.message}</li>)}</ul>
          </div>
        </div>
      ) : null}
      {q.warnings?.length ? (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {q.warnings.map((w) => <li key={w} className="flex gap-2"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />{w}</li>)}
        </ul>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2">
          <CardTitle className="text-base">{title}</CardTitle>
          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums">{inr(q.totalPaise)}</p>
            <p className="text-xs text-muted-foreground">incl. {inr(q.taxPaise)} GST{q.taxProvisional ? " (provisional)" : ""}{frozen ? " · price locked" : ""}</p>
          </div>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <caption className="sr-only">Price breakdown</caption>
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th scope="col" className="py-1 font-normal">Item</th><th scope="col" className="py-1 text-right font-normal">Amount</th><th scope="col" className="py-1 text-right font-normal">GST</th></tr>
            </thead>
            <tbody className="divide-y">
              {q.lines.map((l, i) => (
                <tr key={i} className={cn(l.kind === "DISCOUNT" && "text-emerald-700 dark:text-emerald-400")}>
                  <td className="py-2 pr-2 align-top">
                    {l.steps && l.steps.length > 1 ? (
                      <details>
                        <summary className="cursor-pointer">{l.description}</summary>
                        <ol className="mt-1 space-y-0.5 pl-4 text-xs text-muted-foreground">
                          {l.steps.map((s, j) => (
                            <li key={j}><span className="tabular-nums">{inr(s.toPaise)}</span> · {s.label}</li>
                          ))}
                        </ol>
                      </details>
                    ) : l.description}
                  </td>
                  <td className="py-2 text-right align-top tabular-nums">{l.amountPaise < 0 ? "−" : ""}{inr(Math.abs(l.amountPaise))}</td>
                  <td className="py-2 pl-2 text-right align-top text-xs text-muted-foreground tabular-nums">{rate(l.taxRateBp)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t text-sm">
              <tr><td className="pt-2">Subtotal</td><td className="pt-2 text-right tabular-nums">{inr(q.subtotalPaise)}</td><td /></tr>
              {q.discountPaise ? <tr><td>Discounts</td><td className="text-right tabular-nums">−{inr(q.discountPaise)}</td><td /></tr> : null}
              {q.taxes.map((t) => (
                <tr key={t.rateBp} className="text-muted-foreground"><td>GST {rate(t.rateBp)} on {inr(t.taxablePaise)}</td><td className="text-right tabular-nums">{inr(t.taxPaise)}</td><td /></tr>
              ))}
              <tr className="font-semibold"><td className="pt-2">Total</td><td className="pt-2 text-right tabular-nums">{inr(q.totalPaise)}</td><td /></tr>
            </tfoot>
          </table>
        </CardContent>
      </Card>

      {q.rulesApplied?.length ? (
        <section aria-labelledby="rules-applied" className="space-y-2">
          <h2 id="rules-applied" className="text-sm font-medium">Rules applied</h2>
          <ul className="space-y-1 text-sm">
            {q.rulesApplied.map((r, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2">
                <Badge variant="outline" className="font-normal">{LAYER(r.layer)}</Badge>
                <span>{r.label}</span>
                <span className="text-muted-foreground">· {r.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
