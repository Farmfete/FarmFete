import Link from "next/link";
import { FileText } from "lucide-react";
import { backofficeBooking, cancelPreview } from "@/server/bookings/backoffice";
import { bookingTimeline, receivingAccounts } from "@/server/bookings/backoffice-money";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import {
  addChargeAction, addNoteAction, applyDepositAction, noShowAction, recordPaymentAction, refundAction, rejectReceiptAction, setDepositAction, statusAction,
  verifyReceiptAction, voidChargeAction,
} from "@/app/actions/backoffice";
import { staffCancelAction } from "@/app/actions/payments";
import { ActionButton, ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { CHANNEL_LABEL, METHOD_LABEL, PURPOSE_LABEL, SOURCE_LABEL, StatusBadge } from "@/components/backoffice/labels";
import { RepeatBadge, VipBadge } from "@/components/crm/badges";
import { cn } from "@/lib/utils";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const human = (s: string) => s.replace(/_/g, " ").toLowerCase();

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="col-span-2">{children}</dd>
    </div>
  );
}

function Money({ label, value, strong, tone }: { label: string; value: number; strong?: boolean; tone?: "due" | "credit" }) {
  return (
    <div className={cn("flex justify-between gap-3 py-1 text-sm", strong && "text-base font-semibold")}>
      <span className={strong ? undefined : "text-muted-foreground"}>{label}</span>
      <span className={cn("tabular-nums", tone === "due" && value > 0 && "text-amber-700 dark:text-amber-400", tone === "credit" && "text-sky-700 dark:text-sky-400")}>{formatINR(value)}</span>
    </div>
  );
}

const CHARGE_KINDS = [
  { value: "DAMAGE", label: "Damage" }, { value: "ALA_CARTE", label: "À-la-carte food" }, { value: "LATE_CHECKOUT", label: "Late check-out" },
  { value: "EARLY_CHECKIN", label: "Early check-in" }, { value: "ADDON", label: "Add-on / experience" }, { value: "ADJUSTMENT", label: "Other charge" },
];
const GST = [{ value: "0", label: "No GST" }, { value: "500", label: "5%" }, { value: "1200", label: "12%" }, { value: "1800", label: "18%" }];

// access: backofficeBooking (booking.read) + per-section permissions inside the op; actions are guarded ops.
export default async function ManagerBooking({ params }: PageProps<"/manager/bookings/[code]">) {
  const { code } = await params;
  const b = await backofficeBooking.page(code);
  const timeline = await bookingTimeline.page(code);
  const accounts = b.can.record || b.can.verify ? await receivingAccounts.page() : [];
  const cancelQ = b.can.cancel ? await cancelPreview.page(code) : null;
  const L = b.ledger;
  const primary = b.bookingGuests.find((g) => g.isPrimary);
  const pendingPay = b.payments.filter((p) => p.status === "PENDING_VERIFICATION");
  const cashBank = accounts.filter((a) => a.subtype === "CASH" || a.subtype === "BANK").map((a) => ({ value: a.id, label: a.name }));
  const receiving = accounts.map((a) => ({ value: a.id, label: a.name }));
  const extras = b.folios.find((f) => f.kind === "EXTRAS");
  const stay = b.folios.find((f) => f.kind === "STAY");
  const unpaidExtras = L ? Math.max(0, L.extras.duePaise - L.extras.netPaidPaise) : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={`${b.code} · ${b.contact.firstName} ${b.contact.lastName ?? ""}`.trim()} subtitle={`${b.bookingUnits.map((u) => u.unit.name).join(", ")} · ${formatDate(b.checkIn)} → ${formatDate(b.checkOut)}`}>
        <div className="flex flex-wrap items-center gap-2"><RepeatBadge stays={b.stays} /><VipBadge tags={b.contact.tags} /><StatusBadge status={b.status} /><Link href={`/manager/clients/${b.contact.id}`} className="text-sm underline">Client profile</Link></div>
      </PageHeader>

      {/* status actions */}
      <div className="flex flex-wrap items-center gap-2">
        {b.can.confirm ? <ActionButton action={statusAction.bind(null, b.code, "confirm")} label="Confirm" pendingLabel="Confirming…" /> : null}
        {b.can.checkIn ? <ActionButton action={statusAction.bind(null, b.code, "checkin")} label="Check in" pendingLabel="Checking in…" /> : null}
        {b.can.checkOut ? <ActionButton action={statusAction.bind(null, b.code, "checkout")} label="Check out" pendingLabel="Checking out…" confirm="Check the guest out? Remaining meals are cancelled and the bill is issued." /> : null}
        {b.can.close ? <ActionButton action={statusAction.bind(null, b.code, "close")} label="Close booking" pendingLabel="Closing…" /> : null}
        {b.can.modify ? <Link href={`/manager/bookings/${b.code}/modify`} className={buttonVariants({ size: "sm", variant: "outline" })}>Change dates, home, guests or add-ons</Link> : null}
        {b.can.money ? <a href={`/manager/bookings/${b.code}/documents/bill`} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}><FileText aria-hidden /> Bill (PDF)</a> : null}
      </div>
      {b.contact.isBlocked ? <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm font-medium text-destructive">This guest is blacklisted: {b.contact.blockedReason}</p> : null}
      {["CHECKED_OUT", "CLOSED", "CANCELLED"].includes(b.status) && b.can.money ? <Link href={`/manager/bookings/new?rebook=${b.code}`} className={buttonVariants({ size: "sm", variant: "outline" })}>Rebook this stay</Link> : null}
      {b.status === "HELD" && b.holdExpiresAt ? <p className="text-sm text-amber-700 dark:text-amber-400">Dates held until {formatDateTime(b.holdExpiresAt)}. The booking confirms once {formatINR(b.requiredUpfrontPaise ?? 0)} is received and verified.</p> : null}
      {b.status === "PAYMENT_CONFLICT" ? <p className="text-sm text-destructive">Money arrived after the hold lapsed and the dates were taken. Move the booking to other dates or another home, or refund.</p> : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          {/* guest & stay */}
          <Card>
            <CardHeader><CardTitle className="text-base">Guest and stay</CardTitle></CardHeader>
            <CardContent>
              <dl className="divide-y">
                <Row label="Guest">{b.contact.firstName} {b.contact.lastName} · <a className="underline" href={`tel:${b.contact.phoneE164}`}>{b.contact.phoneE164}</a>{b.contact.email ? <> · {b.contact.email}</> : null}</Row>
                <Row label="Booked by">{SOURCE_LABEL[b.source] ?? b.source}{b.channel !== "DIRECT" ? ` · ${CHANNEL_LABEL[b.channel]}` : ""}{b.channelRef ? ` · ref ${b.channelRef}` : ""}</Row>
                <Row label="Homes">{b.bookingUnits.map((u) => `${u.unit.name}${u.mealPlan ? ` (${u.mealPlan.name})` : ""}`).join(", ")}</Row>
                <Row label="Dates">{formatDate(b.checkIn)} → {formatDate(b.checkOut)}</Row>
                <Row label="Party">{b.adults} adult{b.adults === 1 ? "" : "s"}{b.childAges.length ? `, children aged ${b.childAges.join(", ")}` : ""}{b.pets ? `, ${b.pets} pet${b.pets === 1 ? "" : "s"}` : ""}</Row>
                {b.addOns.length ? <Row label="Add-ons">{b.addOns.length} selected (see charges)</Row> : null}
                {b.arrivalEta ? <Row label="Arriving">{b.arrivalEta}{b.vehicleNumbers.length ? ` · ${b.vehicleNumbers.join(", ")}` : ""}</Row> : null}
                {b.occasion ? <Row label="Occasion">{b.occasion}</Row> : null}
                {b.specialRequests ? <Row label="Requests">{b.specialRequests}</Row> : null}
                {b.billingGstin ? <Row label="GST invoice to">{b.billingName} · {b.billingGstin}<div className="text-xs text-muted-foreground">{b.billingAddress}</div></Row> : null}
                <Row label="Pre-arrival form">{b.preArrivalSubmittedAt ? `in, ${formatDateTime(b.preArrivalSubmittedAt)}` : "not in yet"}</Row>
                {b.idDocuments !== null ? <Row label="ID documents">{b.idDocuments} on file</Row> : null}
                {b.cancelReason ? <Row label="Cancelled">{b.cancelledAt ? formatDateTime(b.cancelledAt) : ""} · {b.cancelReason}</Row> : null}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Guest list and meals</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {b.bookingGuests.length ? (
                <ul className="divide-y">
                  {b.bookingGuests.map((g, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span>{g.fullName}{g.isPrimary ? " (lead)" : ""}{g.age !== null ? `, ${g.age}` : ""}{g.isForeignNational ? ` · ${g.nationality ?? "foreign national"}` : ""}</span>
                      <span className="text-muted-foreground">{g.diet ? human(g.diet) : ""}{g.allergyNotes ? ` · allergy: ${g.allergyNotes}` : ""}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-muted-foreground">No guest list yet{primary ? "" : "; it comes with the pre-arrival form"}.</p>}
              {b.mealServices.length ? (
                <p className="text-muted-foreground">{b.mealServices.length} meal{b.mealServices.length === 1 ? "" : "s"} planned for the kitchen, {formatDate(iso(b.mealServices[0].date))} to {formatDate(iso(b.mealServices[b.mealServices.length - 1].date))}.</p>
              ) : null}
            </CardContent>
          </Card>

          {/* charges */}
          {b.can.money ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Charges</CardTitle>
                <CardDescription>The stay is priced by the engine (change it with “Change dates…”). Extras and damages go on a separate bill.{b.discount ? ` Discount: ${formatINR(-b.discount.amountPaise)} (${b.discount.reason}).` : ""}{b.promoCode ? ` Promo ${b.promoCode}.` : ""}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {[stay, extras].filter(Boolean).map((f) => (
                  <div key={f!.id}>
                    <h3 className="mb-1 text-sm font-medium">{f!.kind === "STAY" ? "Stay" : "Extras and damages"}{f!.isClosed ? " (closed)" : ""}</h3>
                    <table className="w-full text-sm">
                      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">Item</th><th className="py-1 text-right font-normal">Amount</th><th className="py-1 text-right font-normal">GST</th><th className="w-16" /></tr></thead>
                      <tbody className="divide-y">
                        {f!.folioLines.map((l) => (
                          <tr key={l.id} className={l.voidedAt ? "text-muted-foreground line-through" : undefined}>
                            <td className="py-1.5">{l.description}{l.voidReason ? <span className="block text-xs no-underline">voided: {l.voidReason}</span> : null}</td>
                            <td className="py-1.5 text-right tabular-nums">{formatINR(l.amountPaise)}</td>
                            <td className="py-1.5 text-right tabular-nums">{l.taxRateBp ? `${formatINR(l.taxPaise)} (${l.taxRateBp / 100}%)` : "—"}</td>
                            <td className="py-1.5 text-right">
                              {f!.kind === "EXTRAS" && !l.voidedAt && !f!.isClosed && b.can.charge ? (
                                <details className="text-left">
                                  <summary className="cursor-pointer text-xs underline">Void</summary>
                                  <ActionForm action={voidChargeAction.bind(null, b.code, l.id)} submitLabel="Void charge" danger className="mt-2 w-64">
                                    <Field name="reason" label="Reason" required />
                                  </ActionForm>
                                </details>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
                {b.can.charge ? (
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">Add a charge or damage</summary>
                    <ActionForm action={addChargeAction.bind(null, b.code)} submitLabel="Add charge" resetOnSuccess className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Select name="kind" label="Type" options={CHARGE_KINDS} />
                      <Field name="description" label="Description" placeholder="Broken lamp in the Vanity" required />
                      <Field name="amount" label="Amount before GST (₹)" inputMode="decimal" required />
                      <Select name="gst" label="GST" options={GST} hint="Damages are usually without GST; food 5%." />
                    </ActionForm>
                  </details>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* payments */}
          {b.can.money ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payments and refunds</CardTitle>
                <CardDescription>A payment counts once someone other than whoever entered it has verified it.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {b.payments.length ? (
                  <ul className="divide-y text-sm">
                    {b.payments.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                        <div>
                          <div className="font-medium">{formatINR(p.amountPaise)} · {PURPOSE_LABEL[p.purpose]} · {METHOD_LABEL[p.method]}</div>
                          <div className="text-xs text-muted-foreground">
                            {p.receiptNumber} · {formatDateTime(p.receivedAt)}{p.depositAccount ? ` · into ${p.depositAccount.name}` : ""}{p.payerReference ? ` · ref ${p.payerReference}` : ""}
                            {p.enteredBy ? ` · entered by ${p.enteredBy.displayName}` : ""}{p.verifiedBy && p.status === "VERIFIED" ? ` · verified by ${p.verifiedBy.displayName}` : ""}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn("text-xs", p.status === "VERIFIED" ? "text-emerald-700 dark:text-emerald-400" : p.status === "PENDING_VERIFICATION" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>{human(p.status)}</span>
                          {p.status === "VERIFIED" ? <a href={`/manager/bookings/${b.code}/documents/${p.id}`} target="_blank" rel="noreferrer" className="text-xs underline">Receipt</a> : null}
                          {p.status === "PENDING_VERIFICATION" && b.can.verify && p.enteredByMembershipId !== b.me ? (
                            <>
                              <ActionButton action={verifyReceiptAction.bind(null, b.code, p.id)} label="Verify" pendingLabel="Verifying…" />
                              <details>
                                <summary className="cursor-pointer text-xs underline">Reject</summary>
                                <ActionForm action={rejectReceiptAction.bind(null, b.code, p.id)} submitLabel="Reject payment" danger className="mt-2 w-64"><Field name="reason" label="Why" required /></ActionForm>
                              </details>
                            </>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No payments yet.</p>}
                {b.refunds.length ? (
                  <ul className="divide-y text-sm">
                    {b.refunds.map((r) => (
                      <li key={r.id} className="flex justify-between gap-2 py-1.5">
                        <span>Refund {formatINR(r.amountPaise)}{r.receipt.purpose === "SECURITY_DEPOSIT" ? " (deposit)" : ""} · {r.reason}<span className="block text-xs text-muted-foreground">{formatDateTime(r.createdAt)} · {r.destination.replace(/_/g, " ").toLowerCase()}</span></span>
                        <span className="text-xs text-muted-foreground">{human(r.status)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {b.links.length ? <p className="text-xs text-muted-foreground">Payment link{b.links.length > 1 ? "s" : ""}: {b.links.map((l) => `${formatINR(l.amountPaise)} ${human(l.status)}`).join(", ")} · <a className="underline" href={b.links[0].shortUrl!} target="_blank" rel="noreferrer">latest</a></p> : null}

                {b.can.record ? (
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">Record a payment</summary>
                    <ActionForm action={recordPaymentAction.bind(null, b.code)} submitLabel="Record payment" resetOnSuccess className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Select name="purpose" label="For" options={[{ value: "STAY", label: "The stay (advance / part / balance)" }, { value: "EXTRAS", label: "Extras and damages" }, { value: "SECURITY_DEPOSIT", label: "Security deposit (refundable)" }]} />
                      <Field name="amount" label="Amount (₹)" inputMode="decimal" defaultValue={L && L.duePaise > 0 ? paiseToRupeeString(L.duePaise) : undefined} required />
                      <Select name="method" label="How" options={[{ value: "CASH", label: "Cash" }, { value: "UPI_TO_BANK", label: "UPI" }, { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "CARD_POS", label: "Card (POS)" }, { value: "CHEQUE", label: "Cheque" }, { value: "CHANNEL_PAYOUT", label: "OTA payout" }]} />
                      <Select name="account" label="Into" options={[{ value: "", label: "Choose…" }, ...receiving]} hint="Cash into a cash-in-hand account; everything else into the bank." />
                      <Field name="reference" label="UTR / reference" hint="Required except for cash" />
                      <Field name="date" label="Received on" type="date" />
                    </ActionForm>
                  </details>
                ) : null}

                {b.can.verify && L && (L.netPaidPaise > 0 || L.deposit.heldPaise > 0) ? (
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">Refund</summary>
                    <ActionForm action={refundAction.bind(null, b.code)} submitLabel="Refund" danger className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Select name="from" label="From" options={[{ value: "BILL", label: `Bill payments (up to ${formatINR(L.netPaidPaise)})` }, { value: "DEPOSIT", label: `Security deposit (held ${formatINR(L.deposit.heldPaise)})` }]} />
                      <Field name="amount" label="Amount (₹)" inputMode="decimal" required />
                      <Select name="method" label="Paid back by" options={[{ value: "RAZORPAY", label: "Razorpay (to the original online payment)" }, { value: "CASH", label: "Cash" }, { value: "UPI_TO_BANK", label: "UPI" }, { value: "BANK_TRANSFER", label: "Bank transfer" }]} />
                      <Select name="account" label="From account" options={[{ value: "", label: "— (Razorpay)" }, ...cashBank]} />
                      <Field name="reason" label="Reason" required />
                      <Field name="reference" label="UTR / reference" />
                    </ActionForm>
                  </details>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* cancel / no-show */}
          {b.can.cancel || b.can.noShow ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Cancel or no-show</CardTitle></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                {b.can.cancel && cancelQ ? (
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">Cancel booking</summary>
                    <p className="mt-2 text-sm text-muted-foreground">{cancelQ.daysBefore} day{cancelQ.daysBefore === 1 ? "" : "s"} before check-in, the policy refunds {cancelQ.refundPercent}%: {formatINR(cancelQ.refundPaise)} of {formatINR(cancelQ.paidPaise)} paid. Change the amount only with a reason.</p>
                    <ActionForm action={staffCancelAction.bind(null, "/manager", b.code)} submitLabel="Cancel booking" danger className="mt-3">
                      <Field name="refund" label="Refund by Razorpay (₹)" inputMode="decimal" defaultValue={paiseToRupeeString(cancelQ.refundPaise)} hint="Cash/bank refunds: enter 0 here, then use Refund above." />
                      <Field name="reason" label="Reason" required />
                    </ActionForm>
                  </details>
                ) : null}
                {b.can.noShow ? (
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">Mark no-show</summary>
                    <p className="mt-2 text-sm text-muted-foreground">Frees the dates for resale. The advance is retained.</p>
                    <ActionForm action={noShowAction.bind(null, b.code)} submitLabel="Mark no-show" danger className="mt-3"><Field name="reason" label="Reason" required /></ActionForm>
                  </details>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* timeline */}
          <Card>
            <CardHeader><CardTitle className="text-base">Timeline</CardTitle></CardHeader>
            <CardContent>
              {timeline.events.length ? (
                <ol className="space-y-2 text-sm">
                  {timeline.events.map((e, i) => (
                    <li key={i} className="grid grid-cols-[9rem_1fr] gap-3">
                      <time className="text-xs text-muted-foreground" dateTime={e.at.toISOString()}>{formatDateTime(e.at)}</time>
                      <span><span className={e.kind === "status" ? "font-medium" : undefined}>{e.title}</span> <span className="text-muted-foreground">· {e.who}</span>{e.detail ? <span className="block text-xs text-muted-foreground">{e.detail}</span> : null}</span>
                    </li>
                  ))}
                </ol>
              ) : <EmptyState>Nothing yet.</EmptyState>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Messages sent</CardTitle></CardHeader>
            <CardContent>
              {timeline.messages.length ? (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">When</th><th className="py-1 font-normal">To</th><th className="py-1 font-normal">Message</th><th className="py-1 font-normal">Status</th></tr></thead>
                  <tbody className="divide-y">
                    {timeline.messages.map((m) => (
                      <tr key={m.id}>
                        <td className="py-1.5 text-xs text-muted-foreground">{formatDateTime(m.sentAt ?? m.createdAt)}</td>
                        <td className="py-1.5">{m.audience === "staff" ? "Staff · " : ""}{m.channel.toLowerCase()} {m.recipient}</td>
                        <td className="py-1.5">{m.subject ?? m.templateKey}</td>
                        <td className="py-1.5 text-xs">{human(m.state)}{m.suppressedReason ? ` (${m.suppressedReason})` : ""}{m.ackRequired ? (m.acknowledgedAt ? " · acknowledged" : " · not acknowledged") : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="text-sm text-muted-foreground">No messages yet.</p>}
            </CardContent>
          </Card>
        </div>

        {/* right column */}
        <div className="space-y-4">
          {L ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Balance</CardTitle></CardHeader>
              <CardContent>
                <Money label="Stay" value={L.stay.duePaise} />
                {L.extras.duePaise ? <Money label="Extras and damages" value={L.extras.duePaise} /> : null}
                <Money label="Total" value={L.totalPaise} strong />
                <Money label="Paid (verified, after refunds)" value={L.netPaidPaise} />
                <div className="mt-1 border-t pt-1">
                  {L.duePaise >= 0 ? <Money label="Due" value={L.duePaise} strong tone="due" /> : <Money label="In credit (to refund)" value={-L.duePaise} strong tone="credit" />}
                </div>
                {pendingPay.length ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{formatINR(pendingPay.reduce((s, p) => s + p.amountPaise, 0))} waiting for verification.</p> : null}
              </CardContent>
            </Card>
          ) : null}

          {L ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Security deposit</CardTitle>
                <CardDescription>Refundable and kept apart from the bill. It becomes income only when used for damages.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Money label="Asked for" value={L.deposit.requiredPaise} />
                  <Money label="Received" value={L.deposit.receivedPaise} />
                  {L.deposit.appliedPaise ? <Money label="Used for charges" value={L.deposit.appliedPaise} /> : null}
                  {L.deposit.refundedPaise ? <Money label="Returned" value={L.deposit.refundedPaise} /> : null}
                  <Money label="Held now" value={L.deposit.heldPaise} strong />
                  {L.deposit.pendingPaise ? <p className="text-xs text-amber-700 dark:text-amber-400">{formatINR(L.deposit.pendingPaise)} waiting for verification.</p> : null}
                </div>
                {b.can.modify ? (
                  <details>
                    <summary className="cursor-pointer text-sm underline">Change amount asked</summary>
                    <ActionForm action={setDepositAction.bind(null, b.code)} submitLabel="Save" className="mt-2"><Field name="amount" label="Deposit (₹)" inputMode="decimal" defaultValue={paiseToRupeeString(L.deposit.requiredPaise)} /></ActionForm>
                  </details>
                ) : null}
                {b.can.verify && L.deposit.heldPaise > 0 && unpaidExtras > 0 ? (
                  <details open>
                    <summary className="cursor-pointer text-sm underline">Use the deposit for damages / extras</summary>
                    <ActionForm action={applyDepositAction.bind(null, b.code)} submitLabel="Apply deposit" className="mt-2">
                      <Field name="amount" label="Amount (₹)" inputMode="decimal" defaultValue={paiseToRupeeString(Math.min(unpaidExtras, L.deposit.heldPaise))} hint={`Unpaid extras: ${formatINR(unpaidExtras)}`} />
                    </ActionForm>
                  </details>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader><CardTitle className="text-base">Staff tasks</CardTitle></CardHeader>
            <CardContent>
              {b.tasks.length ? (
                <ul className="space-y-1.5 text-sm">
                  {b.tasks.map((t) => (
                    <li key={t.id} className={cn("flex justify-between gap-2", t.state === "CANCELLED" && "text-muted-foreground line-through")}>
                      <span>{t.title}<span className="block text-xs text-muted-foreground">{formatDateTime(t.dueAt)}{t.assigneeRole ? ` · ${human(t.assigneeRole)}` : ""}</span></span>
                      <span className="text-xs text-muted-foreground">{human(t.state)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Tasks are created when the booking is confirmed.</p>}
              <Link href={`/manager/tasks?from=${b.checkIn}`} className="mt-3 inline-block text-sm underline">Task board</Link>
            </CardContent>
          </Card>

          {b.bookingChangeRequests.length ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Guest requests</CardTitle></CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                {b.bookingChangeRequests.map((r) => (
                  <p key={r.id}>{human(r.kind)} · <span className={r.status === "PENDING" ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}>{human(r.status)}</span>{r.note ? <span className="block text-xs text-muted-foreground">{r.note}</span> : null}</p>
                ))}
                {b.bookingChangeRequests.some((r) => r.status === "PENDING") ? <Link href="/manager/requests" className="inline-block underline">Review requests</Link> : null}
              </CardContent>
            </Card>
          ) : null}

          {b.can.money ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Documents</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                <a href={`/manager/bookings/${b.code}/documents/bill`} target="_blank" rel="noreferrer" className="block underline">Bill / tax invoice (PDF)</a>
                {b.invoices.map((i) => <p key={i.id} className="text-muted-foreground">{human(i.kind)} {i.number ?? ""} · {human(i.status)}{i.issuedAt ? ` · ${formatDate(iso(i.issuedAt))}` : ""}</p>)}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader><CardTitle className="text-base">Internal notes</CardTitle><CardDescription>Staff only. Never shown to the guest.</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {b.notes.map((n) => (
                <div key={n.id} className={cn("rounded-md border p-2 text-sm", n.isPinned && "border-primary/50 bg-primary/5")}>
                  <p className="whitespace-pre-line">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{n.author?.displayName ?? "staff"} · {formatDateTime(n.createdAt)}{n.isPinned ? " · pinned" : ""}</p>
                </div>
              ))}
              <ActionForm action={addNoteAction.bind(null, b.code)} submitLabel="Add note" resetOnSuccess>
                <TextArea name="body" label="Note" required />
                <Checkbox name="pinned" label="Pin to the top" />
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
