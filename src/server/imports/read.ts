import "server-only";
import ExcelJS from "exceljs";
import { parseCsv } from "@/lib/csv";

/** One sheet as header → text per row. Excel dates become YYYY-MM-DD; numbers keep their digits. */
export type Sheet = { headers: string[]; rows: { rowNumber: number; cells: Record<string, string> }[] };

const iso = (d: Date) => d.toISOString().slice(0, 10);

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return iso(v);
  if (typeof v === "object") {
    if ("result" in v && v.result !== undefined) return cellText(v.result as ExcelJS.CellValue); // formula
    if ("text" in v && typeof v.text === "string") return v.text; // hyperlink
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    return "";
  }
  return String(v).trim();
}

export async function readSheet(bytes: Uint8Array, fileName: string): Promise<Sheet> {
  let grid: string[][];
  if (/\.xlsx$/i.test(fileName)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as never);
    const ws = wb.worksheets.find((w) => w.state === "visible" && !/^(notes|read me|readme|help)$/i.test(w.name)) ?? wb.worksheets[0];
    if (!ws) throw new Error("The workbook has no sheets");
    grid = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const out: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) out.push(cellText(row.getCell(c).value));
      grid.push(out);
    });
  } else if (/\.(csv|txt)$/i.test(fileName)) {
    grid = parseCsv(new TextDecoder().decode(bytes));
  } else throw new Error("Upload an Excel (.xlsx) or CSV file. From Google Sheets: File → Download → Microsoft Excel or CSV.");
  const [head, ...body] = grid;
  if (!head) throw new Error("The file is empty");
  const headers = head.map((h) => h.trim());
  return {
    headers,
    rows: body
      .map((r, i) => ({ rowNumber: i + 2, cells: Object.fromEntries(headers.map((h, j) => [h, (r[j] ?? "").trim()])) }))
      .filter((r) => Object.values(r.cells).some(Boolean)),
  };
}
