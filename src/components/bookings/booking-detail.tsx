import Link from "next/link";
import { currentActor } from "@/lib/access/guard";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { blockDetail, bookingDetail, bookingPrice } from "@/server/availability/ops";
import { QuoteBreakdown } from "@/components/pricing/quote-breakdown";
import { releaseHoldAction, unblockAction } from "@/app/actions/availability";
import { ActionButton } from "@/components/forms/form";
import { BookingMoney } from "@/components/bookings/booking-money";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const humanStatus = (s: string) => s.replace(/_/g, " ").toLowerCase();

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="col-span-2">{children}</dd>
    </div>
  );
}

export async function BookingDetailPage({ base, code }: { base: "/admin" | "/staff"; code: string }) {
  const b = await bookingDetail.page(code);
  const actor = await currentActor();
  const canManage = actor.kind === "staff" && actor.permissions.has("booking.manage");
  const primary = b.bookingGuests.find((g) => g.isPrimary) ?? b.bookingGuests[0];
  const isHold = b.status === "HELD" || b.status === "AWAITING_PAYMENT";
  const canSeePrice = actor.kind === "staff" && actor.permissions.has("folio.read");
  const price = canSeePrice ? await bookingPrice.page(b.id) : null;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title={b.code} subtitle={primary?.fullName}>
        <div className="flex gap-2">
          {canManage ? <Link href={`/manager/bookings/${b.code}`} className={buttonVariants({ size: "sm" })}>Open in back office</Link> : null}
          <Link href={`${base}/calendar?date=${iso(b.checkInDate)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Calendar</Link>
        </div>
      </PageHeader>
      <Card>
        <CardContent>
          <dl className="divide-y">
            <Row label="Status"><Badge variant={isHold ? "secondary" : "default"}>{humanStatus(b.status)}</Badge></Row>
            {isHold && b.holdExpiresAt ? <Row label="Hold expires">{formatDateTime(b.holdExpiresAt)}{b.holdReason ? ` · ${b.holdReason}` : ""}</Row> : null}
            <Row label="Stay">{b.bookingUnits.map((u) => u.unit.name).join(", ")}</Row>
            <Row label="Dates">{formatDate(iso(b.checkInDate))} → {formatDate(iso(b.checkOutDate))}</Row>
            <Row label="Guests">{b.adults} adult{b.adults === 1 ? "" : "s"}{b.childAges.length ? `, ${b.childAges.length} child${b.childAges.length === 1 ? "" : "ren"} (ages ${b.childAges.join(", ")})` : ""}</Row>
            <Row label="Source">{humanStatus(b.source)}</Row>
            <Row label="Payment">{humanStatus(b.paymentState)}</Row>
            {b.occasion ? <Row label="Occasion">{b.occasion}</Row> : null}
            {b.arrivalEta ? <Row label="Arriving">{b.arrivalEta}{b.vehicleNumbers.length ? ` · ${b.vehicleNumbers.join(", ")}` : ""}</Row> : null}
            {b.specialRequests ? <Row label="Requests">{b.specialRequests}</Row> : null}
            {b.billingGstin ? <Row label="GST invoice to">{b.billingName} · {b.billingGstin}</Row> : null}
            {b.policyAcceptedAt ? <Row label="Policies accepted">{formatDateTime(b.policyAcceptedAt)}</Row> : null}
            {b.preArrivalSubmittedAt ? <Row label="Arrival form">sent {formatDateTime(b.preArrivalSubmittedAt)}</Row> : null}
          </dl>
        </CardContent>
      </Card>
      {price ? (
        <>
          <QuoteBreakdown q={price} title="Price (locked when the dates were held)" frozen={price.status === "ACCEPTED"} />
          {price.overrideReason ? <p className="text-sm text-muted-foreground">Manual change or override: {price.overrideReason}</p> : null}
          <p className="text-xs text-muted-foreground">Rule set {price.ruleVersion}. Later rate or rule changes don&apos;t affect this booking.</p>
        </>
      ) : canSeePrice ? <p className="text-sm text-muted-foreground">No price stored for this booking (created before pricing, or imported).</p> : null}
      {actor.kind === "staff" && actor.permissions.has("payment.read") ? (
        <BookingMoney base={base} code={b.code} canRefund={actor.permissions.has("payment.verify")} canCancel={actor.permissions.has("booking.manage") && actor.permissions.has("payment.verify")} />
      ) : null}
      {isHold && canManage ? (
        <ActionButton action={releaseHoldAction.bind(null, base, b.id, b.code)} label="Release hold" pendingLabel="Releasing…" danger confirm={`Release the hold on ${b.code}? The dates become free for others.`} />
      ) : null}
      <section aria-labelledby="history" className="space-y-2">
        <h2 id="history" className="text-sm font-medium">History</h2>
        <ol className="space-y-1 text-sm text-muted-foreground">
          {b.bookingStatusHistories.map((h, i) => (
            <li key={i}>{formatDateTime(h.createdAt)} · {humanStatus(h.toStatus)}{h.trigger ? ` · ${h.trigger}` : ""}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}

export async function BlockDetailPage({ base, id }: { base: "/admin" | "/staff"; id: string }) {
  const b = await blockDetail.page(id);
  const actor = await currentActor();
  const canManage = actor.kind === "staff" && actor.permissions.has("inventory.manage");
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title={b.kind === "MAINTENANCE" ? "Maintenance block" : "Owner block"} subtitle={b.unit.name}>
        <Link href={`${base}/calendar?date=${iso(b.startAt)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Calendar</Link>
      </PageHeader>
      <Card>
        <CardContent>
          <dl className="divide-y">
            <Row label="Reason">{b.reason}</Row>
            <Row label="From">{formatDateTime(b.startAt)}</Row>
            <Row label="Until">{formatDateTime(b.endAt)}</Row>
            <Row label="Status">{b.isActive ? "Active" : "Removed"}</Row>
          </dl>
        </CardContent>
      </Card>
      {b.isActive && canManage ? <ActionButton action={unblockAction.bind(null, base, b.id)} label="Remove block" pendingLabel="Removing…" danger confirm="Remove this block? The dates become bookable." /> : null}
    </div>
  );
}
