import Link from "next/link";
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Lock, Plus } from "lucide-react";
import { currentActor } from "@/lib/access/guard";
import { assertDate, todayLocal } from "@/lib/format/dates";
import { calendarRange, calendarView } from "@/server/availability/ops";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-header";
import { CalendarGrid, CalendarLegend } from "./calendar-grid";
import { cn } from "@/lib/utils";

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function validDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try { assertDate(v); return v; } catch { return null; }
}

export async function CalendarPage({ base, searchParams }: { base: "/admin" | "/staff"; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "month";
  const today = todayLocal();
  const anchor = validDate(sp.date) ?? today;
  const range = calendarRange(view, anchor);
  const cal = await calendarView.page({ from: range.from, days: range.days });
  const actor = await currentActor();
  const perms = actor.kind === "staff" ? actor.permissions : new Set<string>();
  const canHold = perms.has("booking.manage");
  const canBlock = perms.has("inventory.manage");
  const title = view === "month" ? MONTH.format(new Date(`${range.from}T00:00:00Z`)) : `${SHORT.format(new Date(`${range.from}T00:00:00Z`))} – ${SHORT.format(new Date(`${cal.dates.at(-1)}T00:00:00Z`))}`;
  const link = (params: Record<string, string>) => `${base}/calendar?${new URLSearchParams({ view, date: anchor, ...params })}`;
  const btn = buttonVariants({ variant: "outline", size: "sm" });

  return (
    <div className="space-y-4">
      <PageHeader title="Calendar" subtitle={`${title} · each cell is one night`}>
        <div className="flex flex-wrap gap-2">
          {canHold ? <Link href={`${base}/bookings/new`} className={buttonVariants({ size: "sm" })}><Plus aria-hidden /> Hold dates</Link> : null}
          {canBlock ? <Link href={`${base}/bookings/new?mode=block`} className={btn}><Lock aria-hidden /> Block dates</Link> : null}
        </div>
      </PageHeader>
      <nav className="flex flex-wrap items-center gap-2" aria-label="Calendar navigation">
        <Link href={link({ date: range.prev })} className={btn} aria-label={view === "month" ? "Previous month" : "Previous week"}><ChevronLeft aria-hidden /></Link>
        <Link href={link({ date: today })} className={btn}>Today</Link>
        <Link href={link({ date: range.next })} className={btn} aria-label={view === "month" ? "Next month" : "Next week"}><ChevronRight aria-hidden /></Link>
        <span className="mx-2 h-5 w-px bg-border" aria-hidden />
        <Link href={link({ view: "month" })} aria-current={view === "month" ? "page" : undefined} className={cn(btn, view === "month" && "bg-accent")}><CalendarDays aria-hidden /> Month</Link>
        <Link href={link({ view: "week" })} aria-current={view === "week" ? "page" : undefined} className={cn(btn, view === "week" && "bg-accent")}><CalendarRange aria-hidden /> Week</Link>
      </nav>
      <CalendarLegend />
      <CalendarGrid rows={cal.rows} dates={cal.dates} today={today} base={base} canCreate={canHold || canBlock} compact={view === "month"} />
      <p className="text-xs text-muted-foreground">
        Booking the whole property blocks every cottage, and booking a cottage blocks the whole property. Holds free up on their own when they expire.
      </p>
    </div>
  );
}
