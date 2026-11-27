import Link from "next/link";
import { FileSpreadsheet, FileText } from "lucide-react";
import { reportTable, REPORTS, type ReportName } from "@/server/books/export";
import { todayLocal } from "@/lib/format/dates";
import { PageHeader } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { AccountsTabs } from "@/components/accounts/tabs";
import { ReportTable } from "@/components/accounts/report-table";
import { cn } from "@/lib/utils";

const NAMES: Record<ReportName, string> = { pnl: "Profit & loss", cashflow: "Cash flow", gst: "GST", units: "By home", types: "By booking type", trial: "Trial balance" };

function quarters(today: string) {
  const fy = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  return [fy, fy - 1].flatMap((y) => [4, 3, 2, 1].map((q) => ({ value: `${y}-Q${q}`, label: `Q${q} FY${String(y).slice(2)}-${String(y + 1).slice(2)}` })));
}

// access: reportTable (books.read)
export default async function Reports({ searchParams }: PageProps<"/manager/accounts/reports">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const report = (REPORTS as readonly string[]).includes(one("report") ?? "") ? (one("report") as ReportName) : "pnl";
  const kind = (["month", "quarter", "fy", "custom"].includes(one("kind") ?? "") ? one("kind") : report === "gst" ? "fy" : "month") as "month" | "quarter" | "fy" | "custom";
  const q = { kind, anchor: one("anchor"), from: one("from"), to: one("to"), compare: (one("compare") ?? "both") as "both", depreciation: one("dep") !== "off", asOf: one("asOf") };
  const t = await reportTable.page(report, q);
  const today = todayLocal("Asia/Kolkata");
  const params = new URLSearchParams(Object.entries({ report, kind, anchor: q.anchor, from: q.from, to: q.to, compare: q.compare, dep: q.depreciation ? "on" : "off", asOf: q.asOf }).filter(([, v]) => v) as [string, string][]);
  const sel = "block h-9 rounded-md border bg-transparent px-2 text-sm";
  const fyNow = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" subtitle="Accrual: revenue is earned at check-out; cash flow shows when money moved">
        <div className="flex gap-2">
          <a href={`/manager/accounts/export?${params}&format=xlsx`} className={buttonVariants({ size: "sm", variant: "outline" })}><FileSpreadsheet aria-hidden />Excel</a>
          <a href={`/manager/accounts/export?${params}&format=pdf`} className={buttonVariants({ size: "sm", variant: "outline" })}><FileText aria-hidden />PDF</a>
        </div>
      </PageHeader>
      <AccountsTabs current="/manager/accounts/reports" />
      <nav aria-label="Report" className="flex flex-wrap gap-1">
        {REPORTS.map((r) => <Link key={r} href={`/manager/accounts/reports?report=${r}`} aria-current={r === report ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-sm", r === report ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{NAMES[r]}</Link>)}
      </nav>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="report" value={report} />
        {report === "trial" ? (
          <label className="space-y-1"><span className="text-muted-foreground">As of</span><input type="date" name="asOf" defaultValue={q.asOf ?? today} className={sel} /></label>
        ) : (
          <>
            <label className="space-y-1"><span className="text-muted-foreground">Period</span>
              <select name="kind" defaultValue={kind} className={sel}><option value="month">Month</option><option value="quarter">Quarter</option><option value="fy">Financial year (Apr–Mar)</option><option value="custom">Custom dates</option></select></label>
            {kind === "month" ? <label className="space-y-1"><span className="text-muted-foreground">Month</span><input type="month" name="anchor" defaultValue={q.anchor ?? today.slice(0, 7)} className={sel} /></label> : null}
            {kind === "quarter" ? <label className="space-y-1"><span className="text-muted-foreground">Quarter</span><select name="anchor" defaultValue={q.anchor} className={sel}>{quarters(today).map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></label> : null}
            {kind === "fy" ? <label className="space-y-1"><span className="text-muted-foreground">Year</span><select name="anchor" defaultValue={q.anchor ?? String(fyNow)} className={sel}>{[fyNow, fyNow - 1, fyNow - 2].map((y) => <option key={y} value={y}>FY {y}-{String(y + 1).slice(2)}</option>)}</select></label> : null}
            {kind === "custom" ? <><label className="space-y-1"><span className="text-muted-foreground">From</span><input type="date" name="from" defaultValue={q.from} className={sel} /></label><label className="space-y-1"><span className="text-muted-foreground">To</span><input type="date" name="to" defaultValue={q.to} className={sel} /></label></> : null}
            {report === "pnl" ? (
              <>
                <label className="space-y-1"><span className="text-muted-foreground">Compare with</span>
                  <select name="compare" defaultValue={q.compare} className={sel}><option value="both">Previous period and last year</option><option value="previous">Previous period</option><option value="last_year">Same period last year</option><option value="none">Nothing</option></select></label>
                <label className="space-y-1"><span className="text-muted-foreground">Depreciation</span>
                  <select name="dep" defaultValue={q.depreciation ? "on" : "off"} className={sel}><option value="on">Include</option><option value="off">Leave out</option></select></label>
              </>
            ) : null}
          </>
        )}
        <button type="submit" className={buttonVariants({ size: "sm" })}>Show</button>
      </form>
      <div>
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="mb-2 text-sm text-muted-foreground">{t.subtitle}</p>
        <ReportTable t={t} />
      </div>
    </div>
  );
}
