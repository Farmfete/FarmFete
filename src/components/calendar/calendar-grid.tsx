import Link from "next/link";
import type { CalendarCell, CalendarRow } from "@/server/availability/engine";
import { addDays } from "@/lib/format/dates";
import { cn } from "@/lib/utils";

export const STATE_STYLE: Record<CalendarCell["state"], { cell: string; label: string; swatch: string }> = {
  free: { cell: "bg-background hover:bg-accent", label: "Free", swatch: "border bg-background" },
  held: { cell: "bg-amber-200 text-amber-950 hover:bg-amber-300 dark:bg-amber-500/40 dark:text-amber-50", label: "Held (awaiting payment)", swatch: "bg-amber-200 dark:bg-amber-500/40" },
  confirmed: { cell: "bg-emerald-600 text-white hover:bg-emerald-700", label: "Confirmed", swatch: "bg-emerald-600" },
  blocked: {
    cell: "bg-zinc-300 text-zinc-900 bg-[repeating-linear-gradient(135deg,transparent_0_5px,rgb(0_0_0/0.08)_5px_10px)] hover:bg-zinc-400 dark:bg-zinc-600 dark:text-zinc-50",
    label: "Blocked (maintenance, owner, channel)", swatch: "bg-zinc-300 dark:bg-zinc-600",
  },
};

export function CalendarLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
      {(Object.keys(STATE_STYLE) as CalendarCell["state"][]).map((s) => (
        <li key={s} className="flex items-center gap-1.5"><span className={cn("inline-block size-3 rounded-sm", STATE_STYLE[s].swatch)} aria-hidden />{STATE_STYLE[s].label}</li>
      ))}
    </ul>
  );
}

const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function describe(row: CalendarRow, c: CalendarCell) {
  const when = DAY_MONTH.format(d(c.date));
  const what = c.state === "free" ? "free" : [STATE_STYLE[c.state].label.split(" (")[0].toLowerCase(), c.bookingCode, c.label, c.source, c.via ? `via ${c.via}` : null].filter(Boolean).join(", ");
  return `${row.name}, night of ${when}: ${what}`;
}

/**
 * Units × nights. Tap a booked cell to open the booking, a block to open the block, and a
 * free cell (if you may create bookings) to start a hold or block for that unit and night.
 */
export function CalendarGrid({
  rows, dates, today, base, canCreate, compact,
}: { rows: CalendarRow[]; dates: string[]; today: string; base: "/admin" | "/staff"; canCreate: boolean; compact: boolean }) {
  const hrefFor = (row: CalendarRow, c: CalendarCell): string | null => {
    if (c.bookingCode) return `${base}/bookings/${c.bookingCode}`;
    if (c.blockId) return `${base}/calendar/blocks/${c.blockId}`;
    if (c.state === "free" && canCreate && row.isActive && c.date >= today) {
      return `${base}/bookings/new?unit=${row.unitId}&checkIn=${c.date}&checkOut=${addDays(c.date, 1)}`;
    }
    return null;
  };
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-max min-w-full border-collapse text-xs">
        <caption className="sr-only">Availability by unit and night</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-36 border-b bg-card px-3 py-2 text-left font-medium">Unit</th>
            {dates.map((date) => {
              const wd = WEEKDAY.format(d(date));
              const weekend = wd === "Sat" || wd === "Sun";
              return (
                <th key={date} scope="col" className={cn("border-b border-l px-0.5 py-1 text-center font-normal", weekend && "bg-muted/60", date === today && "bg-primary/10 text-primary")}>
                  <span className="block text-[10px] text-muted-foreground">{compact ? wd.slice(0, 2) : wd}</span>
                  <span className={cn("block font-medium", date === today && "font-bold")}>{compact ? Number(date.slice(8)) : DAY_MONTH.format(d(date))}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.unitId} className={cn(!row.isActive && "opacity-50")}>
              <th scope="row" className={cn("sticky left-0 z-10 border-b bg-card px-3 py-1.5 text-left font-medium", row.parentUnitId && "pl-6 font-normal")}>
                {row.name}
                {row.kind === "WHOLE_PROPERTY" ? <span className="block text-[10px] font-normal text-muted-foreground">Whole property</span> : null}
                {!row.isActive ? <span className="block text-[10px] font-normal text-muted-foreground">Inactive</span> : null}
              </th>
              {row.cells.map((c) => {
                const href = hrefFor(row, c);
                const label = describe(row, c);
                const text = c.state === "free" ? "" : compact ? (c.arrival ? (c.bookingCode?.slice(-3) ?? c.source?.slice(0, 3) ?? "•") : "") : c.arrival ? (c.label ?? c.bookingCode ?? c.source ?? "") : "";
                const inner = <span className="block truncate px-1 leading-7">{text || " "}</span>;
                return (
                  <td key={c.date} className={cn("h-8 border-b border-l p-0", compact ? "w-8 min-w-8" : "w-28 min-w-28", STATE_STYLE[c.state].cell, c.via && "opacity-80")} title={label}>
                    {href ? (
                      <Link href={href} aria-label={label} className="block h-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">{inner}</Link>
                    ) : (
                      <span aria-label={label} role="img" className="block h-full">{inner}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
