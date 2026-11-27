"use client";

import { compactINR, fmt, type Kind } from "@/lib/insights/format";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/**
 * Charts (Recharts) in the validated reference palette: one hue for a single series, blue /
 * orange / aqua for up to three; thin marks, rounded data ends, recessive grid, one axis,
 * a legend whenever there's more than one series, a tooltip on hover. Every chart has a table
 * with the same numbers beside it.
 */

export type { Kind };
export type ChartSpec = { title: string; type: "bar" | "line" | "hbar"; x: string; data: Record<string, string | number | null>[]; series: { key: string; label: string }[]; kind: Kind };

const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];

const tick = (kind: Kind) => (v: number) => (kind === "money" ? compactINR(v) : kind === "pct" ? `${v}%` : String(v));

/** Palette as CSS custom properties, light and dark (selected steps, not a flip). */
export function VizStyles() {
  return (
    <style>{`
      .viz { --series-1:#2a78d6; --series-2:#eb6834; --series-3:#1baf7a; --viz-grid:#e4e3df; --viz-ink:#52514e; }
      @media (prefers-color-scheme: dark) { :root:where(:not([data-theme="light"])) .viz { --series-1:#3987e5; --series-2:#d95926; --series-3:#199e70; --viz-grid:#33332f; --viz-ink:#c3c2b7; } }
      :root[data-theme="dark"] .viz, .dark .viz { --series-1:#3987e5; --series-2:#d95926; --series-3:#199e70; --viz-grid:#33332f; --viz-ink:#c3c2b7; }
    `}</style>
  );
}

function TooltipBox({ active, payload, label, kind }: { active?: boolean; payload?: { name?: string; value?: number; color?: string }[]; label?: string | number; kind: Kind }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((p, i) => (
        <p key={i} className="flex items-center gap-2"><span className="inline-block size-2 rounded-full" style={{ background: p.color }} aria-hidden />{p.name}: <span className="tabular-nums">{fmt(p.value, kind)}</span></p>
      ))}
    </div>
  );
}

export function InsightChart({ chart, height = 240 }: { chart: ChartSpec; height?: number }) {
  const many = chart.series.length > 1;
  const axis = { stroke: "var(--viz-grid)", tick: { fill: "var(--viz-ink)", fontSize: 11 }, tickLine: false };
  const tip = <Tooltip cursor={{ fill: "var(--viz-grid)", opacity: 0.4 }} content={(p) => <TooltipBox {...(p as unknown as Parameters<typeof TooltipBox>[0])} kind={chart.kind} />} />;
  const legend = many ? <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: "var(--viz-ink)" }}>{v}</span>} /> : null;
  const label = `${chart.title}: ${chart.data.map((d) => `${d[chart.x]} ${chart.series.map((s) => fmt(d[s.key], chart.kind)).join(" / ")}`).join(", ")}`;
  return (
    <figure className="viz" aria-label={label}>
      <figcaption className="mb-2 text-sm font-medium">{chart.title}</figcaption>
      <div style={{ height: chart.type === "hbar" ? Math.max(120, chart.data.length * 34 + 40) : height }}>
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === "line" ? (
            <LineChart data={chart.data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
              <XAxis dataKey={chart.x} {...axis} />
              <YAxis {...axis} axisLine={false} width={56} tickFormatter={tick(chart.kind)} domain={chart.kind === "rating" ? [0, 5] : [0, "auto"]} />
              {tip}{legend}
              {chart.series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={{ r: 4, fill: SERIES[i], strokeWidth: 2, stroke: "var(--card, #fff)" }} activeDot={{ r: 5, fill: SERIES[i], stroke: "var(--card, #fff)" }} connectNulls isAnimationActive={false} />)}
            </LineChart>
          ) : chart.type === "hbar" ? (
            <BarChart data={chart.data} layout="vertical" margin={{ top: 0, right: 64, left: 8, bottom: 0 }}>
              <XAxis type="number" hide />
              <YAxis type="category" dataKey={chart.x} {...axis} axisLine={false} width={150} />
              {tip}
              {chart.series.map((s, i) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
                  <LabelList dataKey={s.key} position="right" formatter={(v: unknown) => fmt(v, chart.kind)} style={{ fill: "var(--viz-ink)", fontSize: 11 }} />
                </Bar>
              ))}
            </BarChart>
          ) : (
            <BarChart data={chart.data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
              <XAxis dataKey={chart.x} {...axis} interval={0} />
              <YAxis {...axis} axisLine={false} width={56} tickFormatter={tick(chart.kind)} />
              {tip}{legend}
              {chart.series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />)}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** The next 30 nights: share of homes taken, each night (weekends marked). */
export function OccupancyStrip({ days }: { days: { date: string; occupancyPct: number | null; taken: number; units: number; bookedPaise: number; weekend: boolean }[] }) {
  const data = days.map((d) => ({ ...d, label: new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), booked: d.bookedPaise / 100, occ: d.occupancyPct ?? 0 }));
  return (
    <div className="viz space-y-1">
      <div style={{ height: 150 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 4, left: 4, bottom: 0 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis dataKey="label" stroke="var(--viz-grid)" tick={{ fill: "var(--viz-ink)", fontSize: 10 }} tickLine={false} interval={4} />
            <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v) => `${v}%`} stroke="var(--viz-grid)" axisLine={false} tick={{ fill: "var(--viz-ink)", fontSize: 10 }} tickLine={false} width={40} />
            <Tooltip cursor={{ fill: "var(--viz-grid)", opacity: 0.4 }} content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as (typeof data)[number];
              return <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-sm"><p className="font-medium">{d.label}{d.weekend ? " (weekend)" : ""}</p><p>{d.taken} of {d.units} homes taken ({fmt(d.occupancyPct, "pct")})</p><p>On the books: {fmt(d.booked, "money")}</p></div>;
            }} />
            <Bar dataKey="occ" name="Occupancy" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.date} fill="var(--series-1)" fillOpacity={d.weekend ? 1 : 0.7} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-muted-foreground">Darker bars are Friday and Saturday nights. Hover a night for homes taken and revenue on the books.</p>
    </div>
  );
}
