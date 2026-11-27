import "server-only";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { defineOp } from "@/lib/access/op";
import { InvalidRequest } from "@/server/availability/engine";
import { bookingTypeProfitability, cashFlow, gstSummary, profitAndLoss, trialBalance, unitProfitability, type PnlQuery } from "./reports";

/**
 * Every Owner report as one table shape, written out as Excel (numbers stay numbers, in rupees)
 * or PDF (A4 landscape, paginated). Same numbers as the screen: both call the report ops.
 */

export type Cell = string | number | null;
export type Row = { cells: Cell[]; style?: "heading" | "total" | "ratio"; /** number format for this row's values (overrides the column's) */ kind?: "money" | "pct" | "count" };
/** How cell i of a row is formatted. */
export const cellKind = (t: Table, r: Row, i: number) => (i > 0 && r.kind ? r.kind : r.style === "ratio" && i > 0 ? "pct" : t.columns[i]?.kind);
export type Table = { title: string; subtitle: string; columns: { label: string; kind: "text" | "money" | "pct" | "count" }[]; rows: Row[] };

const R = (p: number | null | undefined) => (p === null || p === undefined ? null : p / 100);

export const REPORTS = ["pnl", "trial", "cashflow", "gst", "units", "types"] as const;
export type ReportName = (typeof REPORTS)[number];

/** Builds the table for a report with the same query the screen used. Runs the report op inside this op's transaction. */
export const reportTable = defineOp({ perm: "books.read" }, async (ctx, name: ReportName, q: PnlQuery & { asOf?: string }) => {
  // the report ops run inside this op's transaction, each checking its own rule
  const run = <A extends unknown[], T>(op: { within: (c: typeof ctx, ...a: A) => Promise<T> }, ...a: A) => op.within(ctx, ...a);
  if (name === "pnl") {
    const r = await run(profitAndLoss, q);
    return {
      title: "Profit and loss", subtitle: `${r.entity} · ${r.periods.map((p) => p.label).join(" vs ")}`,
      columns: [{ label: "", kind: "text" }, ...r.periods.map((p, i) => ({ label: i === 0 ? p.label : `${p.label}`, kind: "money" as const })), { label: "% of revenue", kind: "pct" }],
      rows: r.lines.map((l) => ({
        style: l.kind === "heading" ? "heading" : l.kind === "total" ? "total" : l.kind === "ratio" ? "ratio" : undefined,
        cells: [l.label, ...r.periods.map((_, i) => (l.kind === "heading" ? null : l.kind === "ratio" ? (l.values[i] ?? null) : R(l.values[i]))), l.kind === "account" || l.kind === "total" ? l.pctOfRevenue : null],
      })),
    } satisfies Table;
  }
  if (name === "trial") {
    const r = await run(trialBalance, q.asOf);
    return {
      title: "Trial balance", subtitle: `As of ${r.asOf}${r.balanced ? "" : " · DOES NOT BALANCE"}`,
      columns: [{ label: "Code", kind: "text" }, { label: "Account", kind: "text" }, { label: "Debit", kind: "money" }, { label: "Credit", kind: "money" }],
      rows: [...r.rows.map((x) => ({ cells: [x.code, x.name, R(x.debitPaise || null), R(x.creditPaise || null)] as Cell[] })), { style: "total", cells: ["", "Total", R(r.debitPaise), R(r.creditPaise)] }],
    } satisfies Table;
  }
  if (name === "cashflow") {
    const r = await run(cashFlow, q);
    const rows: Row[] = [{ style: "total", cells: ["Cash, bank and Razorpay at the start", R(r.openingPaise)] }];
    for (const s of r.sections) {
      rows.push({ style: "heading", cells: [`${s.section[0].toUpperCase()}${s.section.slice(1)} activities`, null] });
      for (const l of s.lines) rows.push({ cells: [l.label, R(l.amount)] });
      rows.push({ style: "total", cells: [`Net ${s.section}`, R(s.totalPaise)] });
    }
    rows.push({ style: "total", cells: ["Net change", R(r.netPaise)] }, { style: "total", cells: ["Cash, bank and Razorpay at the end", R(r.closingPaise)] });
    return { title: "Cash flow", subtitle: r.period.label, columns: [{ label: "", kind: "text" }, { label: "Amount", kind: "money" }], rows } satisfies Table;
  }
  if (name === "gst") {
    const r = await run(gstSummary, q);
    return {
      title: "GST summary (output tax)", subtitle: `${r.entity.name}${r.entity.gstin ? ` · GSTIN ${r.entity.gstin}` : ""} · ${r.period.label}`,
      columns: [{ label: "Month", kind: "text" }, { label: "Taxable revenue", kind: "money" }, ...r.rates.map((x) => ({ label: `GST @ ${Number(x) / 100}%`, kind: "money" as const })), { label: "Output GST", kind: "money" }, { label: "Paid", kind: "money" }, { label: "Payable (running)", kind: "money" }],
      rows: [...r.rows.map((x) => ({ cells: [x.month, R(x.taxablePaise), ...r.rates.map((k) => R(x.byRate[k] ?? 0)), R(x.outputPaise), R(x.paidPaise), R(x.payablePaise)] as Cell[] })),
        { style: "total", cells: ["Total", R(r.rows.reduce((s, x) => s + x.taxablePaise, 0)), ...r.rates.map((k) => R(r.rows.reduce((s, x) => s + (x.byRate[k] ?? 0), 0))), R(r.totalOutputPaise), R(r.rows.reduce((s, x) => s + x.paidPaise, 0)), null] }],
    } satisfies Table;
  }
  if (name === "units") {
    const r = await run(unitProfitability, q);
    return {
      title: "Profitability by home", subtitle: r.period.label,
      columns: [{ label: "Home", kind: "text" }, { label: "Nights", kind: "count" }, { label: "Revenue", kind: "money" }, { label: "Per night", kind: "money" }, { label: "Direct costs", kind: "money" }, { label: "Own expenses", kind: "money" }, { label: "Contribution", kind: "money" }, { label: "Margin", kind: "pct" }, { label: "Shared costs", kind: "money" }, { label: "After shared", kind: "money" }],
      rows: [...r.rows.map((x) => ({ cells: [x.name, x.nights, R(x.revenuePaise), R(x.revenuePerNightPaise), R(x.directPaise), R(x.operatingPaise), R(x.contributionPaise), x.marginPct, R(x.sharedCostPaise), R(x.afterSharedPaise)] as Cell[] })),
        { style: "total", cells: ["Not assigned to a home", null, R(r.shared.revenuePaise), null, R(r.shared.directPaise), R(r.shared.operatingPaise), null, null, null, null] }],
    } satisfies Table;
  }
  if (name === "types") {
    const r = await run(bookingTypeProfitability, q);
    return {
      title: "Profitability by booking type", subtitle: r.period.label,
      columns: [{ label: "Booking type", kind: "text" }, { label: "Bookings", kind: "count" }, { label: "Revenue", kind: "money" }, { label: "Per booking", kind: "money" }, { label: "OTA commission", kind: "money" }, { label: "Gateway fees", kind: "money" }, { label: "Contribution", kind: "money" }, { label: "Margin", kind: "pct" }],
      rows: r.rows.map((x) => ({ cells: [x.label, x.bookings, R(x.revenuePaise), R(x.perBookingPaise), R(x.commissionPaise), R(x.feesPaise), R(x.contributionPaise), x.marginPct] })),
    } satisfies Table;
  }
  throw new InvalidRequest("Unknown report");
});

export async function tableToXlsx(t: Table): Promise<Uint8Array> {
  return tablesToXlsx([t]);
}

/** Several tables, one sheet each (sheet names from the table titles). */
export async function tablesToXlsx(tables: Table[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "FarmFete";
  const used = new Set<string>();
  for (const t of tables) {
    let name = t.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
    for (let i = 2; used.has(name); i++) name = `${t.title.slice(0, 27)} (${i})`;
    used.add(name);
    const ws = wb.addWorksheet(name);
    ws.addRow([t.title]).font = { bold: true, size: 14 };
    ws.addRow([t.subtitle]).font = { color: { argb: "FF666666" } };
    ws.addRow([]);
    const head = ws.addRow(t.columns.map((c) => c.label));
    head.font = { bold: true };
    head.eachCell((c) => { c.border = { bottom: { style: "thin" } }; });
    for (const r of t.rows) {
      const row = ws.addRow(r.cells.map((v, i) => (cellKind(t, r, i) === "pct" && typeof v === "number" ? v / 100 : v)));
      if (r.style === "heading" || r.style === "total") row.font = { bold: true };
      if (r.style === "total") row.eachCell((c) => { c.border = { top: { style: "thin" } }; });
      row.eachCell((cell, n) => {
        const k = cellKind(t, r, n - 1);
        cell.numFmt = k === "money" ? '#,##,##0.00;[Red]-#,##,##0.00' : k === "pct" ? "0.0%" : k === "count" ? "General" : "@";
      });
    }
    t.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.kind === "text" ? (i === 0 ? 38 : 24) : 16; });
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const inr = (v: number) => (v < 0 ? "-" : "") + Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Standard PDF fonts can't draw ₹ and some dashes; keep to their character set. */
const safe = (s: string) => s.replace(/₹/g, "Rs ").replace(/[–—]/g, "-").replace(/[·]/g, "|").replace(/[^\x20-\x7E]/g, "");

export async function tableToPdf(t: Table): Promise<Uint8Array> {
  return tablesToPdf([t]);
}

/** Tables one after another (A4 landscape), with an optional cover title. */
export async function tablesToPdf(tables: Table[], cover?: { title: string; subtitle: string }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 36;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  if (cover) {
    page.drawText(safe(cover.title), { x: M, y, size: 20, font: bold });
    y -= 22;
    page.drawText(safe(cover.subtitle), { x: M, y, size: 10, font, color: rgb(0.4, 0.4, 0.4) });
    y -= 30;
  }
  for (const [ti, t] of tables.entries()) {
    const first = t.columns[0]?.kind === "text" ? 220 : 100;
    const textCols = t.columns.filter((c, i) => i > 0 && c.kind === "text").length;
    const rest = (W - 2 * M - first - textCols * 110) / Math.max(1, t.columns.filter((c, i) => i > 0 && c.kind !== "text").length);
    const widths = t.columns.map((c, i) => (i === 0 ? first : c.kind === "text" ? 110 : rest));
    const head = () => {
      page.drawText(safe(t.title), { x: M, y, size: 13, font: bold });
      y -= 15;
      page.drawText(safe(t.subtitle).slice(0, 160), { x: M, y, size: 8.5, font, color: rgb(0.4, 0.4, 0.4) });
      y -= 18;
      let x = M;
      t.columns.forEach((c, i) => {
        const s = safe(c.label);
        const size = Math.min(8, (8 * (widths[i] - 8)) / Math.max(1, bold.widthOfTextAtSize(s, 8)));
        const w = bold.widthOfTextAtSize(s, size);
        page.drawText(s, { x: c.kind === "text" ? x : x + widths[i] - w - 4, y, size, font: bold });
        x += widths[i];
      });
      y -= 4;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6 });
      y -= 12;
    };
    if (ti > 0 && y < M + 90) { page = pdf.addPage([W, H]); y = H - M; }
    head();
    for (const r of t.rows) {
      if (y < M + 20) { page = pdf.addPage([W, H]); y = H - M; head(); }
      const f = r.style === "heading" || r.style === "total" ? bold : font;
      if (r.style === "total") page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.3, color: rgb(0.6, 0.6, 0.6) });
      let x = M;
      r.cells.forEach((v, i) => {
        const k = cellKind(t, r, i);
        const s = v === null || v === undefined ? "" : typeof v === "number" ? (k === "money" ? inr(v) : k === "pct" ? `${v.toFixed(1)}%` : String(v)) : safe(String(v));
        const size = 8.5;
        const w = f.widthOfTextAtSize(s, size);
        const clipped = k === "text" && w > widths[i] - 6 ? s.slice(0, Math.floor((s.length * (widths[i] - 6)) / w)) : s;
        page.drawText(clipped, { x: k === "text" ? x + (r.style === undefined && i === 0 && t.title === "Profit and loss" ? 10 : 0) : x + widths[i] - f.widthOfTextAtSize(clipped, size) - 4, y, size, font: f, color: typeof v === "number" && v < 0 ? rgb(0.7, 0.1, 0.1) : rgb(0, 0, 0) });
        x += widths[i];
      });
      y -= r.style === "heading" ? 15 : 13;
    }
    y -= 18;
  }
  return pdf.save();
}
