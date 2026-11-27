import Link from "next/link";
import { myBooking } from "@/server/guest/bookings";
import { myCancellationQuote } from "@/server/guest/self-service";
import { PageHeader } from "@/components/shell/page-header";
import { CancelConfirm } from "@/components/guest/cancel-confirm";
import { inr } from "@/components/guest/labels";

export default async function Cancel({ params }: PageProps<"/guest/b/[code]/cancel">) {
  const { code } = await params;
  const b = await myBooking.page(code);
  if (!b.can.cancel) return (<><PageHeader title="Cancel booking" subtitle={b.code} /><p>This booking can&apos;t be cancelled online{b.bookingChangeRequests.some((r) => r.status === "PENDING") ? " while a request is waiting" : ""}. <Link className="underline" href={`/guest/b/${b.code}`}>Back</Link></p></>);
  const q = await myCancellationQuote.page(code);
  return (
    <>
      <PageHeader title="Cancel booking" subtitle={b.code} />
      <div className="mb-6 rounded-lg border p-4">
        <p className="text-sm text-muted-foreground">If you cancel today ({q.daysBefore} day{q.daysBefore === 1 ? "" : "s"} before check-in)</p>
        <p className="mt-2 text-3xl font-semibold tabular-nums">{inr(q.refundPaise)}</p>
        <p className="text-sm">comes back to your original payment ({q.refundPercent}% of the stay is refundable; you&apos;ve paid {inr(q.paidPaise)} of {inr(q.totalPaise)}).</p>
        {!q.selfService ? <p className="mt-3 rounded-md bg-muted p-3 text-sm">Our cancellation policy is being finalised, so our manager confirms every cancellation personally. The amount above is what the current policy gives.</p> : <p className="mt-3 text-sm text-muted-foreground">Refunds reach you in 5–7 working days after we send them.</p>}
        {q.policy ? <Link href="/cancellation-policy" className="mt-2 inline-block text-sm underline">Read the policy</Link> : null}
      </div>
      <CancelConfirm code={b.code} refundPaise={q.refundPaise} selfService={q.selfService} />
    </>
  );
}
