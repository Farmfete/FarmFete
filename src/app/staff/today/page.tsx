import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { todayBoard } from "@/server/caretaker/today";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";
import { formatPhone } from "@/lib/format/phone";
import { formatINR } from "@/lib/format/money";

type Row = Awaited<ReturnType<typeof todayBoard.page>>["arrivals"][number];

function Stay({ b }: { b: Row }) {
  return (
    <li className="flex items-start justify-between gap-2 py-2">
      <div>
        <p className="font-medium">{b.contact.firstName} {b.contact.lastName}</p>
        <p className="text-sm text-muted-foreground">
          {b.bookingUnits.map((p) => p.unit.name).join(", ")} · {b.adults}A{b.childAges.length ? ` ${b.childAges.length}C` : ""}
        </p>
        {b.contact.phoneE164 ? <a className="text-sm text-primary" href={`tel:${b.contact.phoneE164}`}>{formatPhone(b.contact.phoneE164)}</a> : null}
        {b.arrivalEta ? <p className="text-sm text-muted-foreground">ETA {b.arrivalEta}{b.vehicleNumbers.length ? ` · ${b.vehicleNumbers.join(", ")}` : ""}</p> : null}
      </div>
      <div className="flex flex-col items-end gap-1">
        <Badge variant="outline">{b.code}</Badge>
        {b.balanceDuePaise > 0 ? <Badge variant="destructive">Collect {formatINR(b.balanceDuePaise)}</Badge> : null}
      </div>
    </li>
  );
}

function Section({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title} <span className="text-muted-foreground">({rows.length})</span></CardTitle></CardHeader>
      <CardContent>{rows.length ? <ul className="divide-y">{rows.map((b) => <Stay key={b.id} b={b} />)}</ul> : <EmptyState>None</EmptyState>}</CardContent>
    </Card>
  );
}

export default async function Today() {
  const board = await todayBoard.page();
  return (
    <div className="space-y-4">
      <PageHeader title="Today" subtitle={formatDate(board.today)}>
        <Link href="/staff/calendar" className={buttonVariants({ variant: "outline", size: "sm" })}><CalendarDays aria-hidden /> Calendar</Link>
      </PageHeader>
      <Section title="Arriving" rows={board.arrivals} />
      <Section title="In-house" rows={board.inHouse} />
      <Section title="Leaving" rows={board.departures} />
      <Section title="Next 2 days" rows={board.upcoming} />
    </div>
  );
}
