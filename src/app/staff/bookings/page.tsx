import Link from "next/link";
import { CalendarDays, Plus, Tag } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { next30Bookings } from "@/server/manager/boards";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";

export default async function Bookings() {
  const rows = await next30Bookings.page();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return (
    <div className="space-y-3">
      <PageHeader title="Next 30 days" subtitle="Stays overlapping the next 30 days">
        <div className="flex gap-2">
          <Link href="/staff/calendar" className={buttonVariants({ variant: "outline", size: "sm" })}><CalendarDays aria-hidden /> Calendar</Link>
          <Link href="/staff/quote" className={buttonVariants({ variant: "outline", size: "sm" })}><Tag aria-hidden /> Quote</Link>
          <Link href="/staff/bookings/new" className={buttonVariants({ size: "sm" })}><Plus aria-hidden /> Hold</Link>
        </div>
      </PageHeader>
      {rows.length === 0 ? <EmptyState>No stays.</EmptyState> : null}
      <ul className="divide-y rounded-lg border bg-card">
        {rows.map((b) => (
          <li key={b.id} className="space-y-1 px-4 py-3">
            <div className="flex items-center justify-between">
              <Link href={`/staff/bookings/${b.code}`} className="font-medium underline-offset-4 hover:underline">{b.contact.firstName} {b.contact.lastName}</Link>
              <Badge variant={b.status === "HELD" ? "secondary" : "default"}>{b.status.replace("_", " ").toLowerCase()}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {b.bookingUnits.map((p) => `${p.unit.name}${p.ratePlan ? ` (${p.ratePlan.name})` : ""}`).join(", ")} · {formatDate(iso(b.checkInDate))} → {formatDate(iso(b.checkOutDate))} · {b.code}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
