import Link from "next/link";
import { CalendarClock, Download, FileText, Pencil, RotateCcw, Star, XCircle } from "lucide-react";
import { myBooking } from "@/server/guest/bookings";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";
import { TrackOnMount } from "@/components/site/analytics";
import { PayBalance } from "@/components/guest/pay-balance";
import { CHANGE_LABEL, DIET_LABEL, MEAL_LABEL, STATUS_LABEL, inr } from "@/components/guest/labels";
import { cn } from "@/lib/utils";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

export default async function GuestBooking({ params }: PageProps<"/guest/b/[code]">) {
  const { code } = await params;
  const b = await myBooking.page(code);
  const a = b.account;
  const confirmed = ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "CLOSED"].includes(b.status);
  const stay = b.folios.find((f) => f.kind === "STAY");
  const extrasFolio = b.folios.find((f) => f.kind === "EXTRAS");
  const unit = b.bookingUnits[0];
  const rebook = unit ? `/book?${new URLSearchParams({ unit: unit.unitId, adults: String(b.adults), children: b.childAges.join(",") })}` : "/book";
  const meals = new Map<string, { meal: string; diets: Record<string, number> }[]>();
  for (const m of b.mealServices) {
    const d = iso(m.date);
    meals.set(d, [...(meals.get(d) ?? []), { meal: m.mealType, diets: m.dietCounts as Record<string, number> }]);
  }
  const pending = b.bookingChangeRequests.find((r) => r.status === "PENDING");
  return (
    <>
      {/* purchase: once per booking, the first time the guest sees it confirmed (i.e. paid its advance) */}
      {confirmed ? <TrackOnMount event="purchase" onceKey={`ff_purchase_${b.code}`} params={{ currency: "INR", value: Math.round(a.netPaidPaise / 100), transaction_id: b.code, items: b.bookingUnits.map((u) => ({ item_id: u.unit.name, item_name: u.unit.name, quantity: 1 })) }} /> : null}
      <PageHeader title={b.bookingUnits.map((p) => p.unit.name).join(", ")} subtitle={`${b.code} · ${formatDate(b.checkIn)} → ${formatDate(b.checkOut)}`}>
        <Badge variant={b.status === "CANCELLED" ? "outline" : "secondary"}>{STATUS_LABEL[b.status] ?? b.status}</Badge>
      </PageHeader>

      {b.status === "PAYMENT_CONFLICT" ? <p className="mb-4 rounded-md bg-amber-100 p-3 text-sm">Your payment reached us after the dates were taken. Your money is safe; our manager will call you to move your stay or refund you in full.</p> : null}

      <Card className="mb-4">
        <CardHeader><CardTitle>Payment</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md bg-muted p-3"><dt className="text-xs text-muted-foreground">Total</dt><dd className="text-lg font-semibold tabular-nums">{inr(a.duePaise)}</dd></div>
            <div className="rounded-md bg-muted p-3"><dt className="text-xs text-muted-foreground">Paid</dt><dd className="text-lg font-semibold tabular-nums">{inr(a.netPaidPaise)}</dd></div>
            <div className={cn("rounded-md p-3", a.balancePaise > 0 ? "bg-amber-100" : "bg-muted")}><dt className="text-xs text-muted-foreground">Due</dt><dd className="text-lg font-semibold tabular-nums">{inr(a.balancePaise)}</dd></div>
          </dl>
          {b.can.payBalance ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Please pay the balance before you arrive. {b.paymentIntents[0]?.shortUrl ? "We've also sent you a payment link." : ""}</p>
              <PayBalance code={b.code} balancePaise={a.balancePaise} />
            </div>
          ) : null}
          {b.refunds.length ? (
            <ul className="text-sm">
              {b.refunds.map((r, i) => <li key={i}>Refund {inr(r.amountPaise)}: {r.status === "SUCCEEDED" ? "sent to your account" : r.status === "FAILED" ? "failed — we'll contact you" : r.status === "APPROVAL_REQUIRED" ? "being approved" : "on its way (5–7 working days)"}</li>)}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {stay ? <a href={`/guest/b/${b.code}/documents/bill`} className={buttonVariants({ variant: "outline", size: "sm" })}><FileText aria-hidden /> {["CHECKED_OUT", "CLOSED"].includes(b.status) ? "Invoice" : "Bill"} (PDF)</a> : null}
            {b.receipts.map((r) => (
              <a key={r.id} href={`/guest/b/${b.code}/documents/${r.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}><Download aria-hidden /> Receipt {inr(r.amountPaise)}</a>
            ))}
          </div>
        </CardContent>
      </Card>

      {["CONFIRMED", "PRE_ARRIVAL"].includes(b.status) ? (
        <Card className="mb-4">
          <CardHeader><CardTitle>Before you arrive</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {b.can.preArrival ? (
              <>
                <p className="text-sm">{b.preArrivalSubmittedAt ? "Thanks — we have your details. You can update them until check-in." : "Tell us who's coming, what everyone eats, and when you'll arrive. It takes about three minutes."}</p>
                <Link href={`/guest/b/${b.code}/arrival`} className={buttonVariants({ size: "sm" })}><CalendarClock aria-hidden /> {b.preArrivalSubmittedAt ? "Update arrival details" : "Fill in arrival details"}</Link>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">The arrival form opens on {formatDate(b.can.preArrivalOpensOn)}. We&apos;ll message you.</p>
            )}
            {pending ? <p className="rounded-md bg-muted p-3 text-sm">Your request ({CHANGE_LABEL[pending.kind]}) is with our manager. We&apos;ll reply soon.</p> : null}
            <div className="flex flex-wrap gap-2">
              {b.can.change ? <Link href={`/guest/b/${b.code}/change`} className={buttonVariants({ variant: "outline", size: "sm" })}><Pencil aria-hidden /> Request a change</Link> : null}
              {b.can.cancel ? <Link href={`/guest/b/${b.code}/cancel`} className={buttonVariants({ variant: "ghost", size: "sm" })}><XCircle aria-hidden /> Cancel booking</Link> : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {b.can.review || b.can.rebook ? (
        <Card className="mb-4">
          <CardHeader><CardTitle>{b.can.review ? "How was your stay?" : "Come back soon"}</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {b.can.review ? <Link href={`/guest/b/${b.code}/review`} className={buttonVariants({ size: "sm" })}><Star aria-hidden /> Leave a review</Link> : null}
            {b.can.rebook ? <Link href={rebook} className={buttonVariants({ variant: "outline", size: "sm" })}><RotateCcw aria-hidden /> Book {unit?.unit.name ?? "again"} again</Link> : null}
            {b.review ? <p className="text-sm text-muted-foreground">Thanks for your {b.review.rating}★ review.</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="mb-4">
        <CardHeader><CardTitle>Your stay</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p><span className="font-medium">Check-in</span> {formatDate(b.checkIn)} from {clock(b.property.checkInTime)}{b.arrivalEta ? ` · you expect to arrive around ${clock(b.arrivalEta)}` : ""}</p>
          <p><span className="font-medium">Check-out</span> {formatDate(b.checkOut)} by {clock(b.property.checkOutTime)}</p>
          <p><span className="font-medium">Guests</span> {b.bookingGuests.length > 1 ? b.bookingGuests.map((g) => `${g.fullName}${g.age !== null ? ` (${g.age})` : ""}`).join(", ") : `${b.adults} adult${b.adults === 1 ? "" : "s"}${b.childAges.length ? `, ${b.childAges.length} child${b.childAges.length === 1 ? "" : "ren"}` : ""}`}</p>
          {unit?.mealPlan ? <p><span className="font-medium">Meals</span> {unit.mealPlan.name}</p> : null}
          {b.vehicleNumbers.length ? <p><span className="font-medium">Vehicles</span> {b.vehicleNumbers.join(", ")}</p> : null}
          {b.specialRequests ? <p><span className="font-medium">Requests</span> {b.specialRequests}</p> : null}
          {meals.size ? (
            <ul className="divide-y rounded-md border">
              {[...meals].map(([d, list]) => (
                <li key={d} className="flex flex-wrap justify-between gap-2 p-2.5">
                  <span className="font-medium">{formatDate(d)}</span>
                  <span className="text-muted-foreground">{list.map((m) => `${MEAL_LABEL[m.meal]}${Object.keys(m.diets).length ? ` (${Object.entries(m.diets).map(([k, n]) => `${n} ${DIET_LABEL[k] ?? k}`).join(", ")})` : ""}`).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {b.property.mapUrl ? <a className="text-primary underline" href={b.property.mapUrl}>Directions</a> : null}
        </CardContent>
      </Card>

      {[stay, extrasFolio].filter(Boolean).map((f) => {
        const total = f!.folioLines.reduce((s, l) => s + l.amountPaise + l.taxPaise, 0);
        const tax = f!.folioLines.reduce((s, l) => s + l.taxPaise, 0);
        return (
          <Card key={f!.kind} className="mb-4">
            <CardHeader><CardTitle>{f!.kind === "STAY" ? "Price breakdown" : "Extras (pay at checkout)"}</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableBody>
                  {f!.folioLines.map((l, i) => (
                    <TableRow key={i}><TableCell className="whitespace-normal">{l.description}</TableCell><TableCell className="text-right tabular-nums">{inr(l.amountPaise)}</TableCell></TableRow>
                  ))}
                  <TableRow><TableCell className="text-muted-foreground">GST</TableCell><TableCell className="text-right tabular-nums text-muted-foreground">{inr(tax)}</TableCell></TableRow>
                  <TableRow><TableCell className="font-medium">Total incl. GST</TableCell><TableCell className="text-right font-medium tabular-nums">{inr(total)}</TableCell></TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        );
      })}

      {b.bookingChangeRequests.filter((r) => r.status !== "PENDING").length ? (
        <Card className="mb-4">
          <CardHeader><CardTitle>Earlier requests</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {b.bookingChangeRequests.filter((r) => r.status !== "PENDING").map((r) => (
                <li key={r.id}>{CHANGE_LABEL[r.kind]}: {r.status === "APPROVED" ? "approved" : r.status === "REJECTED" ? "not possible" : r.status.toLowerCase()}{r.decisionNote ? ` — ${r.decisionNote}` : ""}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      {b.property.phone ? <p className="text-center text-sm text-muted-foreground">Questions? Call <a className="underline" href={`tel:${b.property.phone}`}>{b.property.phone}</a></p> : null}
    </>
  );
}
