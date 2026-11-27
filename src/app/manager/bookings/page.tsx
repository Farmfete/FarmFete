import Link from "next/link";
import { Plus } from "lucide-react";
import { bookingsList } from "@/server/bookings/backoffice";
import { formatDate } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge, SOURCE_LABEL, CHANNEL_LABEL } from "@/components/backoffice/labels";
import { BlockedBadge, RepeatBadge } from "@/components/crm/badges";

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);
const iso = (d: Date) => d.toISOString().slice(0, 10);

const STATUS_OPTIONS = [
  ["", "Any status (not lapsed holds)"],
  ["HELD,AWAITING_PAYMENT", "Held / awaiting payment"],
  ["CONFIRMED,PRE_ARRIVAL", "Confirmed (upcoming)"],
  ["CHECKED_IN", "In house"],
  ["CHECKED_OUT", "Checked out (to close)"],
  ["CLOSED", "Closed"],
  ["CANCELLED", "Cancelled"],
  ["NO_SHOW", "No-show"],
  ["PAYMENT_CONFLICT", "Payment conflict"],
  ["HOLD_EXPIRED", "Hold lapsed"],
] as const;

// access: bookingsList (booking.read)
export default async function ManagerBookings({ searchParams }: PageProps<"/manager/bookings">) {
  const sp = await searchParams;
  const filter = {
    from: one(sp.from), to: one(sp.to), status: one(sp.status), unitId: one(sp.unit), source: one(sp.source) as never, channel: one(sp.channel) as never,
    dues: sp.dues === "1" || undefined, formPending: sp.form === "1" || undefined, q: one(sp.q), page: Number(one(sp.page) ?? 1),
  };
  const r = await bookingsList.page(filter);
  const page = (n: number) => `/manager/bookings?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]), page: String(n) })}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Bookings" subtitle={`${r.total} booking${r.total === 1 ? "" : "s"}${filter.q ? ` matching “${filter.q}”` : ""}`}>
        <Link href="/manager/bookings/new" className={buttonVariants({ size: "sm" })}><Plus aria-hidden /> New booking</Link>
      </PageHeader>

      <form method="get" className="grid gap-3 rounded-lg border p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 sm:col-span-2">
          <span className="text-muted-foreground">Search</span>
          <input name="q" defaultValue={filter.q} placeholder="Phone, name or booking ID" className="h-9 w-full rounded-md border bg-transparent px-3" />
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">Staying from</span>
          <input type="date" name="from" defaultValue={filter.from} className="h-9 w-full rounded-md border bg-transparent px-3" />
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">to</span>
          <input type="date" name="to" defaultValue={filter.to} className="h-9 w-full rounded-md border bg-transparent px-3" />
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">Status</span>
          <select name="status" defaultValue={filter.status ?? ""} className="h-9 w-full rounded-md border bg-transparent px-2">
            {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">Home</span>
          <select name="unit" defaultValue={filter.unitId ?? ""} className="h-9 w-full rounded-md border bg-transparent px-2">
            <option value="">Any home</option>
            {r.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">Booked by</span>
          <select name="source" defaultValue={filter.source ?? ""} className="h-9 w-full rounded-md border bg-transparent px-2">
            <option value="">Any source</option>
            {Object.entries(SOURCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">Channel</span>
          <select name="channel" defaultValue={filter.channel ?? ""} className="h-9 w-full rounded-md border bg-transparent px-2">
            <option value="">Any channel</option>
            {Object.entries(CHANNEL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-4 sm:col-span-2 lg:col-span-4">
          <label className="flex items-center gap-2"><input type="checkbox" name="dues" value="1" defaultChecked={!!filter.dues} className="size-4 accent-primary" /> Money still due</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="form" value="1" defaultChecked={!!filter.formPending} className="size-4 accent-primary" /> Pre-arrival form not in</label>
          <button type="submit" className={buttonVariants({ size: "sm" })}>Filter</button>
          <Link href="/manager/bookings" className="text-muted-foreground underline-offset-4 hover:underline">Clear</Link>
        </div>
      </form>

      {r.rows.length === 0 ? (
        <EmptyState>No bookings match. Clear the filters, or take a new booking.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Booking</TableHead><TableHead>Guest</TableHead><TableHead>Home</TableHead><TableHead>Dates</TableHead>
              <TableHead>Status</TableHead><TableHead>Source</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Due</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((b) => (
              <TableRow key={b.id}>
                <TableCell className="font-mono text-xs"><Link href={`/manager/bookings/${b.code}`} className="underline-offset-4 hover:underline">{b.code}</Link></TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1">{b.contact.firstName} {b.contact.lastName} <RepeatBadge stays={b.stays} short /><BlockedBadge blocked={b.contact.isBlocked} /></div>
                  <div className="text-xs text-muted-foreground">{b.contact.phoneE164}</div>
                </TableCell>
                <TableCell>{b.bookingUnits.map((u) => u.unit.name).join(", ")}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(iso(b.checkInDate))} → {formatDate(iso(b.checkOutDate))}</TableCell>
                <TableCell>
                  <StatusBadge status={b.status} />
                  {["CONFIRMED", "PRE_ARRIVAL"].includes(b.status) && !b.preArrivalSubmittedAt ? <div className="mt-1 text-xs text-muted-foreground">form pending</div> : null}
                </TableCell>
                <TableCell className="text-xs">{SOURCE_LABEL[b.source] ?? b.source}{b.channel !== "DIRECT" ? ` · ${CHANNEL_LABEL[b.channel]}` : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{b.quote ? formatINR(b.quote.totalPaise) : "—"}</TableCell>
                <TableCell className={`text-right tabular-nums ${b.balanceDuePaise > 0 ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{b.balanceDuePaise > 0 ? formatINR(b.balanceDuePaise) : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {r.pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {r.page > 1 ? <Link href={page(r.page - 1)} className="underline">Previous</Link> : null}
          <span className="text-muted-foreground">Page {r.page} of {r.pages}</span>
          {r.page < r.pages ? <Link href={page(r.page + 1)} className="underline">Next</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
