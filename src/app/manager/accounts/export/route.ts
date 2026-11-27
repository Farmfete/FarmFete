import { REPORTS, reportTable, tableToPdf, tableToXlsx, type ReportName, type Table } from "@/server/books/export";

/** The report on screen as Excel or PDF (books.read). */
export async function GET(request: Request) {
  const u = new URL(request.url);
  const p = (k: string) => u.searchParams.get(k) || undefined;
  const report = (REPORTS as readonly string[]).includes(p("report") ?? "") ? (p("report") as ReportName) : "pnl";
  const format = p("format") === "pdf" ? "pdf" : "xlsx";
  const q = { kind: (p("kind") ?? (report === "gst" ? "fy" : "month")) as "month", anchor: p("anchor"), from: p("from"), to: p("to"), compare: (p("compare") ?? "both") as "both", depreciation: p("dep") !== "off", asOf: p("asOf") };
  let table: Table | null = null;
  const res = await reportTable.route((t) => { table = t; return new Response(null); }, report, q);
  if (!table) return res; // refused or failed: the guard's own response
  const t = table as Table;
  const name = `farmfete-${report}-${(q.anchor ?? q.from ?? q.asOf ?? "").replace(/[^0-9A-Za-z-]/g, "") || "current"}`;
  const bytes = format === "pdf" ? await tableToPdf(t) : await tableToXlsx(t);
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}.${format}"`, "cache-control": "private, no-store",
    },
  });
}
