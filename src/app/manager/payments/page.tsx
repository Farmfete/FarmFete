import Link from "next/link";
import { currentActor } from "@/lib/access/guard";
import { pendingReceipts } from "@/server/bookings/backoffice-money";
import { formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { rejectReceiptAction, verifyReceiptAction } from "@/app/actions/backoffice";
import { ActionButton, ActionForm, Field } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { METHOD_LABEL, PURPOSE_LABEL } from "@/components/backoffice/labels";

// access: pendingReceipts (payment.verify); verify/reject are guarded ops
export default async function PaymentsToVerify() {
  const rows = await pendingReceipts.page();
  const actor = await currentActor();
  const me = actor.kind === "staff" ? actor.membershipId : null;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Payments to verify" subtitle="Cash, UPI, bank and card payments entered by staff. Check each against the cash box or bank statement; it counts towards the booking only once verified, and never by the person who entered it." />
      {rows.length === 0 ? <EmptyState>Nothing waiting. Payments recorded by staff appear here.</EmptyState> : (
        <ul className="divide-y rounded-lg border">
          {rows.map((r) => {
            const code = r.receiptAllocations[0]?.booking.code ?? null;
            const mine = r.enteredByMembershipId === me;
            return (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="text-sm">
                  <div className="font-medium">{formatINR(r.amountPaise)} · {METHOD_LABEL[r.method]} · {PURPOSE_LABEL[r.purpose]}</div>
                  <div className="text-xs text-muted-foreground">
                    {code ? <Link href={`/manager/bookings/${code}`} className="underline">{code}</Link> : null} · {r.receiptNumber} · {formatDateTime(r.receivedAt)}
                    {r.payerReference ? ` · ref ${r.payerReference}` : ""} · entered by {r.enteredBy?.displayName ?? "staff"}
                  </div>
                </div>
                {mine ? <span className="text-xs text-muted-foreground">You entered this; someone else verifies it.</span> : (
                  <div className="flex flex-wrap items-start gap-2">
                    <ActionButton action={verifyReceiptAction.bind(null, code, r.id)} label="Verify" pendingLabel="Verifying…" />
                    <details>
                      <summary className="cursor-pointer text-sm underline">Reject</summary>
                      <ActionForm action={rejectReceiptAction.bind(null, code, r.id)} submitLabel="Reject payment" danger className="mt-2 w-64"><Field name="reason" label="Why" required /></ActionForm>
                    </details>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
