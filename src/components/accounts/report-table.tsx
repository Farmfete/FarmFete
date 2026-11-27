import { cellKind, type Table as T } from "@/server/books/export";
import { cn } from "@/lib/utils";

const money = (v: number) => `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A report table on screen: same rows and numbers as the Excel / PDF export. */
export function ReportTable({ t }: { t: T }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50">
          <tr>{t.columns.map((c, i) => <th key={i} scope="col" className={cn("px-3 py-2 font-medium", c.kind === "text" ? "text-left" : "text-right")}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, ri) => (
            <tr key={ri} className={cn("border-t", r.style === "total" && "bg-muted/30 font-semibold", r.style === "heading" && "font-semibold", r.style === "ratio" && "text-muted-foreground")}>
              {r.cells.map((v, i) => {
                const k = cellKind(t, r, i);
                const s = v === null || v === undefined ? "" : typeof v === "number" ? (k === "money" ? money(v) : k === "pct" ? `${v.toFixed(1)}%` : String(v)) : v;
                return <td key={i} className={cn("px-3 py-1.5", k === "text" ? "text-left" : "text-right tabular-nums", typeof v === "number" && v < 0 && k === "money" && "text-red-700", i === 0 && !r.style && t.title === "Profit and loss" && "pl-6")}>{s}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
