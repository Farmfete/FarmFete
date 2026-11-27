import { tablesToPdf, tablesToXlsx, type Table } from "@/server/books/export";
import { INSIGHT_REPORTS, insightReport, kpiTable, type Insight, type InsightName } from "@/server/insights/reports";

/** A report as Excel (a sheet per table) or PDF (books.read). */
export async function GET(request: Request) {
  const u = new URL(request.url);
  const p = (k: string) => u.searchParams.get(k) || undefined;
  const name = (INSIGHT_REPORTS as readonly string[]).includes(p("report") ?? "") ? (p("report") as InsightName) : "funnel";
  const format = p("format") === "pdf" ? "pdf" : "xlsx";
  let out: Insight | null = null;
  const res = await insightReport.route((x) => { out = x; return new Response(null); }, name, { kind: (p("kind") ?? "month") as "month", anchor: p("anchor"), from: p("from"), to: p("to"), compare: (p("compare") ?? "both") as "both" });
  if (!out) return res;
  const x = out as Insight;
  const tables: Table[] = [kpiTable(x), ...x.tables];
  const bytes = format === "pdf" ? await tablesToPdf(tables, { title: x.title, subtitle: x.periods.map((q) => q.label).join(" vs ") }) : await tablesToXlsx(tables);
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="farmfete-${name}-${x.periods[0].from}.${format}"`, "cache-control": "private, no-store",
    },
  });
}
