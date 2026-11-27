import Link from "next/link";
import { myBookings } from "@/server/guest/bookings";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";
import { STATUS_LABEL, inr } from "@/components/guest/labels";

export default async function GuestHome() {
  const bookings = await myBookings.page();
  return (
    <>
      <PageHeader title="My bookings" />
      {bookings.length === 0 ? <EmptyState>No bookings yet. <Link className="underline" href="/book">Book a stay</Link></EmptyState> : null}
      <div className="space-y-3">
        {bookings.map((b) => (
          <Link key={b.id} href={`/guest/b/${b.code}`} className="block">
            <Card className="hover:border-primary">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-3">
                  {b.bookingUnits.map((p) => p.unit.name).join(", ")}
                  <Badge variant={b.status === "CANCELLED" ? "outline" : "secondary"}>{STATUS_LABEL[b.status] ?? b.status}</Badge>
                </CardTitle>
                <CardDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>{formatDate(b.checkIn)} → {formatDate(b.checkOut)} · {b.code}</span>
                  {b.balancePaise > 0 && !["CANCELLED", "HOLD_EXPIRED"].includes(b.status) ? <span className="font-medium text-foreground">{inr(b.balancePaise)} due</span> : null}
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
