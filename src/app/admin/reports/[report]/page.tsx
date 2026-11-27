import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSpreadsheet, FileText } from "lucide-react";
import { INSIGHT_REPORTS, insightReport, kpiTable, type InsightName } from "@/server/insights/reports";
import { todayLocal } from "@/lib/format/dates";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { ReportTable } from "@/components/accounts/report-table";
import { InsightChart, VizStyles } from "@/components/insights/charts";

function quarters(today: string) {
  const fy = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  return [fy, fy - 1].flatMap((y) => [4, 3, 2, 1].map((q) => ({ value: `${y}-Q${q}`, label: `Q${q} FY${String(y).slice(2)}-${String(y + 1).slice(2)}` })));
}

// access: insightReport (books.read)
export default async function InsightPage({ params, searchParams }: PageProps<"/admin/reports/[report]">) {
  const { report } = await params;
  if (!(INSIGHT_REPORTS as readonly string[]).includes(report)) notFound();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const kind = (["month", "quarter", "fy", "custom"].includes(one("kind") ?? "") ? one("kind") : "month") as "month" | "quarter" | "fy" | "custom";
  const q = { kind, anchor: one("anchor"), from: one("from"), to: one("to"), compare: (one("compare") ?? "both") as "both" };
  const x = await insightReport.page(report as InsightName, q);
  const today = todayLocal("Asia/Kolkata");
  const fyNow = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const params2 = new URLSearchParams(Object.entries({ report, kind, anchor: q.anchor, from: q.from, to: q.to, compare: q.compare }).filter(([, v]) => v) as [string, string][]);
  const sel = "block h-9 rounded-md border bg-transparent px-2 text-sm";
  return (
    <div className="space-y-5">
      <VizStyles />
      <p className="text-sm"><Link href="/admin/reports" className="text-muted-foreground underline">All reports</Link></p>
      <PageHeader title={x.title} subtitle={x.periods[0].label}>
        <div className="flex gap-2">
          <a href={`/admin/reports/export?${params2}&format=xlsx`} className={buttonVariants({ size: "sm", variant: "outline" })}><FileSpreadsheet aria-hidden />Excel</a>
          <a href={`/admin/reports/export?${params2}&format=pdf`} className={buttonVariants({ size: "sm", variant: "outline" })}><FileText aria-hidden />PDF</a>
        </div>
      </PageHeader>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="space-y-1"><span className="text-muted-foreground">Period</span>
          <select name="kind" defaultValue={kind} className={sel}><option value="month">Month</option><option value="quarter">Quarter</option><option value="fy">Financial year (Apr–Mar)</option><option value="custom">Custom dates</option></select></label>
        {kind === "month" ? <label className="space-y-1"><span className="text-muted-foreground">Month</span><input type="month" name="anchor" defaultValue={q.anchor ?? today.slice(0, 7)} className={sel} /></label> : null}
        {kind === "quarter" ? <label className="space-y-1"><span className="text-muted-foreground">Quarter</span><select name="anchor" defaultValue={q.anchor} className={sel}>{quarters(today).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label> : null}
        {kind === "fy" ? <label className="space-y-1"><span className="text-muted-foreground">Year</span><select name="anchor" defaultValue={q.anchor ?? String(fyNow)} className={sel}>{[fyNow, fyNow - 1, fyNow - 2].map((y) => <option key={y} value={y}>FY {y}-{String(y + 1).slice(2)}</option>)}</select></label> : null}
        {kind === "custom" ? <><label className="space-y-1"><span className="text-muted-foreground">From</span><input type="date" name="from" defaultValue={q.from} className={sel} /></label><label className="space-y-1"><span className="text-muted-foreground">To</span><input type="date" name="to" defaultValue={q.to} className={sel} /></label></> : null}
        <label className="space-y-1"><span className="text-muted-foreground">Compare with</span>
          <select name="compare" defaultValue={q.compare} className={sel}><option value="both">Previous period and last year</option><option value="previous">Previous period</option><option value="last_year">Same period last year</option><option value="none">Nothing</option></select></label>
        <button type="submit" className={buttonVariants({ size: "sm" })}>Show</button>
      </form>
      <ReportTable t={kpiTable(x)} />
      {x.charts.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {x.charts.map((c) => <Card key={c.title}><CardContent className="pt-6"><InsightChart chart={c} /></CardContent></Card>)}
        </div>
      ) : null}
      {x.tables.map((t, i) => (
        <section key={`${t.title}-${i}`} className="space-y-1">
          <h2 className="font-semibold">{t.title}</h2>
          <p className="text-sm text-muted-foreground">{t.subtitle}</p>
          {t.rows.length ? <ReportTable t={t} /> : <p className="text-sm text-muted-foreground">Nothing in this period.</p>}
        </section>
      ))}
    </div>
  );
}
