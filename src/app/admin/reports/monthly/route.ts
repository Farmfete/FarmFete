import { tablesToPdf } from "@/server/books/export";
import { ownerMonthlyReport, previousMonth } from "@/server/insights/monthly";
import { todayLocal } from "@/lib/format/dates";

/** The monthly owner report as PDF: last month, or ?month=YYYY-MM (books.read). The same file is emailed on the 2nd. */
export async function GET(request: Request) {
  const month = new URL(request.url).searchParams.get("month") || previousMonth(todayLocal("Asia/Kolkata"));
  let out: Awaited<ReturnType<typeof ownerMonthlyReport.as>> | null = null;
  const res = await ownerMonthlyReport.route((r) => { out = r; return new Response(null); }, month);
  if (!out) return res;
  const r = out as Awaited<ReturnType<typeof ownerMonthlyReport.as>>;
  const pdf = await tablesToPdf(r.tables, { title: r.title, subtitle: r.subtitle });
  return new Response(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="farmfete-owner-report-${r.month}.pdf"`, "cache-control": "private, no-store" } });
}
