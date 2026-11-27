import Link from "next/link";
import { Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { next30Bookings } from "@/server/manager/boards";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";

export default async function AdminBookings() {
  const rows = await next30Bookings.page();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Next 30 days" subtitle="DASH-01: stays overlapping the window">
        <Link href="/admin/bookings/new" className={buttonVariants({ size: "sm" })}><Plus aria-hidden /> Hold dates</Link>
      </PageHeader>
      <Table>
        <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Guest</TableHead><TableHead>Stay</TableHead><TableHead>Dates</TableHead><TableHead>Status</TableHead><TableHead>Payment</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((b) => (
            <TableRow key={b.id}>
              <TableCell className="font-mono text-xs"><Link href={`/admin/bookings/${b.code}`} className="underline-offset-4 hover:underline">{b.code}</Link></TableCell>
              <TableCell>{b.contact.firstName} {b.contact.lastName}</TableCell>
              <TableCell>{b.bookingUnits.map((p) => p.unit.name).join(", ")}</TableCell>
              <TableCell>{formatDate(iso(b.checkInDate))} → {formatDate(iso(b.checkOutDate))}</TableCell>
              <TableCell><Badge variant="secondary">{b.status.replace("_", " ").toLowerCase()}</Badge></TableCell>
              <TableCell>{b.paymentState.toLowerCase()}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
