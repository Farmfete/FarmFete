/** Number formatting shared by the dashboard (server) and its charts (client). */
export type Kind = "money" | "count" | "pct" | "rating" | "days" | "text";

export const compactINR = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(1)}Cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)}L` : Math.abs(v) >= 1e3 ? `₹${(v / 1e3).toFixed(0)}k` : `₹${Math.round(v)}`);

export const fmt = (v: unknown, kind: Kind) => {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const n = Number(v);
  if (kind === "money") return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
  if (kind === "pct") return `${n.toFixed(1)}%`;
  if (kind === "rating") return `${n.toFixed(2)}★`;
  return n.toLocaleString("en-IN");
};
