import { bookingMoney } from "@/server/payments/admin";
import { refundAction, sendLinkAction, sendQueuedRefundAction, staffCancelAction } from "@/app/actions/payments";
import { ActionButton, ActionForm, Field } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";

const human = (s: string) => s.replace(/_/g, " ").toLowerCase();

/** Money on a booking for Owner/Manager: paid, due, every payment attempt, receipts, refunds, and the actions. */
export async function BookingMoney({ base, code, canRefund, canCancel }: { base: "/admin" | "/staff"; code: string; canRefund: boolean; canCancel: boolean }) {
  const m = await bookingMoney.page(code);
  const a = m.account;
  const queued = m.refunds.filter((r) => r.status === "APPROVAL_REQUIRED" || r.status === "FAILED");
  return (
    <Card>
      <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
      <CardContent className="space-y-5 text-sm">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[["Total", a.duePaise], ["Paid", a.paidPaise], ["Refunded", a.refundedPaise], ["Balance", a.balancePaise]].map(([k, v]) => (
            <div key={k} className="rounded-md bg-muted p-2.5"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{formatINR(v as number)}</dd></div>
          ))}
        </dl>
        <p className="text-muted-foreground">
          Plan: {m.booking.paymentPlan === "ADVANCE" ? `advance of ${formatINR(m.booking.requiredUpfrontPaise ?? 0)} to confirm, balance before arrival` : "paid in full to confirm"}.
          {!m.gatewayReady ? " Razorpay keys aren't set, so links and refunds are off." : ""}
        </p>

        {m.receipts.length ? (
          <div>
            <h3 className="mb-1 font-medium">Receipts</h3>
            <ul className="divide-y rounded-md border">
              {m.receipts.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 p-2"><span>{r.receiptNumber} · {human(r.method)} · {formatDateTime(r.receivedAt)}</span><span className="tabular-nums">{formatINR(r.amountPaise)}</span></li>)}
            </ul>
          </div>
        ) : null}

        {m.intents.length ? (
          <details>
            <summary className="cursor-pointer font-medium">Payment attempts ({m.intents.length})</summary>
            <ul className="mt-1 divide-y rounded-md border">
              {m.intents.map((i) => <li key={i.id} className="flex flex-wrap justify-between gap-2 p-2"><span>{human(i.kind)} · {i.providerOrderId}{i.shortUrl ? <> · <a className="underline" href={i.shortUrl}>link</a></> : null}</span><span><Badge variant="outline">{human(i.status)}</Badge> <span className="tabular-nums">{formatINR(i.amountPaise)}</span></span></li>)}
            </ul>
          </details>
        ) : null}

        {m.refunds.length ? (
          <div>
            <h3 className="mb-1 font-medium">Refunds</h3>
            <ul className="divide-y rounded-md border">
              {m.refunds.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <span>{r.reason} · {formatDateTime(r.createdAt)}{r.providerRefundId ? ` · ${r.providerRefundId}` : ""}</span>
                  <span className="flex items-center gap-2"><Badge variant={r.status === "SUCCEEDED" ? "default" : r.status === "FAILED" ? "destructive" : "secondary"}>{human(r.status)}</Badge><span className="tabular-nums">{formatINR(r.amountPaise)}</span></span>
                </li>
              ))}
            </ul>
            {canRefund ? queued.map((r) => (
              <div key={r.id} className="mt-2"><ActionButton action={sendQueuedRefundAction.bind(null, base, code, r.id)} label={`Send ${formatINR(r.amountPaise)} refund via Razorpay`} confirm={`Send ${formatINR(r.amountPaise)} back to the guest's original payment?`} /></div>
            )) : null}
          </div>
        ) : null}

        {canRefund && a.balancePaise > 0 && ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"].includes(m.booking.status) ? (
          <ActionButton action={sendLinkAction.bind(null, base, code)} label={`Send payment link for ${formatINR(a.balancePaise)}`} />
        ) : null}

        {canRefund && m.refundablePaise > 0 ? (
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer font-medium">Refund to the guest&apos;s payment</summary>
            <ActionForm action={refundAction.bind(null, base, code)} submitLabel="Send refund" pendingLabel="Sending…" className="mt-3">
              <Field name="amount" label="Amount (₹)" inputMode="decimal" hint={`Up to ${formatINR(m.refundablePaise)} paid online`} required />
              <Field name="reason" label="Reason" required />
            </ActionForm>
          </details>
        ) : null}

        {canCancel && m.cancel ? (
          <details className="rounded-md border border-destructive/30 p-3">
            <summary className="cursor-pointer font-medium text-destructive">Cancel this booking</summary>
            <p className="mt-2 text-muted-foreground">
              Policy{m.cancel.policy ? ` v${m.cancel.policy.version} (${human(m.cancel.policy.status)})` : " (none set)"}: {m.cancel.daysBefore} days before check-in, {m.cancel.refundPercent}% refundable → {formatINR(m.cancel.refundPaise)} of {formatINR(m.cancel.paidPaise)} paid.
            </p>
            <ActionForm action={staffCancelAction.bind(null, base, code)} submitLabel="Cancel booking" pendingLabel="Cancelling…" danger className="mt-3">
              <Field name="refund" label="Refund (₹)" inputMode="decimal" defaultValue={String(m.cancel.refundPaise / 100)} hint="Defaults to the policy amount; a different amount needs a reason." />
              <Field name="reason" label="Reason" required />
            </ActionForm>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
