import Link from "next/link";
import { pendingApprovals } from "@/server/manager/boards";
import { reviewQueue } from "@/server/caretaker/money";
import { roomsReadiness } from "@/server/caretaker/rooms";
import { tasksToReview } from "@/server/tasks/assign";
import { ChangeRequests } from "@/components/bookings/change-requests";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { BigForm } from "@/components/staff/client";
import { approveSpendAction, confirmHandoverAction, rejectSpendAction, resolveRoomAction, reviewTaskAction } from "@/app/actions/staff";

const PAID = { CASH_CUSTODY: "from cash box", STAFF_PERSONAL: "own money, to pay back", BANK: "business UPI / bank", ON_CREDIT: "on credit", SUPPLIER_ADVANCE: "supplier advance" } as const;
const field = "h-12 w-full rounded-xl border-2 bg-card px-3 text-base";

// access: pendingApprovals, reviewQueue (expense.approve), roomsReadiness (booking.checkin / maintenance.read), tasksToReview (task.manage)
export default async function Approvals() {
  const q = await reviewQueue.page();
  const { receipts } = await pendingApprovals.page();
  const rooms = (await roomsReadiness.page()).filter((u) => u.open.length);
  const tasks = await tasksToReview.page();
  return (
    <div className="space-y-6">
      <PageHeader title="Approvals" subtitle="Finished tasks, staff spends, cash handed over, counts that didn't match and rooms not ready" />

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Tasks to check ({tasks.length})</h2>
          <Link href="/staff/tasks/new" className="text-sm font-medium underline">+ Assign a task</Link>
        </div>
        {tasks.length === 0 ? <EmptyState>No finished tasks waiting.</EmptyState> : tasks.map((t) => (
          <div key={t.id} className="space-y-3 rounded-xl border-2 bg-card p-3">
            <div>
              <p className="font-semibold">{t.title}</p>
              <p className="text-sm text-muted-foreground">{t.assignee?.displayName ?? "Staff"}{t.unit ? ` · ${t.unit.name}` : ""} · sent {t.submittedAt ? formatDateTime(t.submittedAt) : ""}{t.submittedAt && t.submittedAt > t.dueAt ? " (late)" : ""}</p>
              {t.notes ? <p className="mt-1 text-sm">Asked: {t.notes}</p> : null}
              {t.submitNote ? <p className="mt-1 text-sm">Their note: {t.submitNote}</p> : null}
            </div>
            {t.taskEvidences.length ? (
              <div className="flex flex-wrap gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- private photo through a guarded route */}
                {t.taskEvidences.map((e) => <a key={e.mediaId} href={`/staff/tasks/photo/${e.mediaId}`} target="_blank" rel="noreferrer"><img src={`/staff/tasks/photo/${e.mediaId}`} alt={`Photo for ${t.title}`} className="size-24 rounded-lg object-cover" /></a>)}
              </div>
            ) : <p className="text-sm text-amber-800">No photo sent.</p>}
            {t.mine ? <p className="text-sm text-muted-foreground">This is your own task; someone else checks it.</p> : (
              <div className="grid gap-2 sm:grid-cols-2">
                <BigForm action={reviewTaskAction.bind(null, t.id, "approve")} submit="Approve" />
                <BigForm action={reviewTaskAction.bind(null, t.id, "reopen")} submit="Send back" tone="default">
                  <input name="note" required minLength={3} placeholder="What still needs doing" className={field} />
                </BigForm>
              </div>
            )}
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Rooms not ready ({rooms.length})</h2>
        {rooms.length === 0 ? <EmptyState>All homes ready.</EmptyState> : rooms.map((u) => (
          <div key={u.id} className="space-y-2 rounded-xl border-2 bg-card p-3">
            <p className="font-semibold">{u.name}</p>
            {u.open.map((r) => (
              <div key={r.id} className="space-y-1 text-sm">
                <p>{r.note}</p>
                <p className="text-xs text-muted-foreground">{r.reportedBy.displayName} · {formatDateTime(r.createdAt)}</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- private photo through a guarded route */}
                {r.mediaIds.length ? <div className="flex flex-wrap gap-2">{r.mediaIds.map((m) => <a key={m} href={`/staff/rooms/photo/${m}`} target="_blank" rel="noreferrer"><img src={`/staff/rooms/photo/${m}`} alt="Room report photo" className="size-20 rounded object-cover" /></a>)}</div> : null}
              </div>
            ))}
            <BigForm action={resolveRoomAction.bind(null, u.open[0].id)} submit="Mark fixed: home is ready" tone="default" />
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Spends to approve ({q.spends.length})</h2>
        {q.spends.length === 0 ? <EmptyState>Nothing waiting.</EmptyState> : q.spends.map((e) => {
          const own = e.spentByMembershipId === q.me && !q.isOwner;
          return (
            <details key={e.id} className="rounded-xl border-2 bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3">
                <span><span className="font-medium">{e.description}</span><br /><span className="text-sm text-muted-foreground">{e.spentBy.displayName} · {e.categoryAccount.name} · {PAID[e.fundingSource]} · {formatDateTime(e.incurredAt)}</span></span>
                <span className="text-lg font-semibold tabular-nums">{formatINR(e.totalPaise, { decimals: 0 })}</span>
              </summary>
              <div className="space-y-3 border-t p-3">
                {e.vendor ? <p className="text-sm">Shop: {e.vendor.name}</p> : null}
                {e.receiptMediaIds.length ? <p className="text-sm">{e.receiptMediaIds.map((m, i) => <a key={m} href={`/manager/accounts/bill/${m}`} target="_blank" rel="noreferrer" className="mr-3 underline">Bill {e.receiptMediaIds.length > 1 ? i + 1 : ""}</a>)}</p> : <p className="text-sm text-amber-800">No bill: {e.missingReceiptReason}</p>}
                {own ? <p className="text-sm text-muted-foreground">This is your own spend; another manager or the owner approves it.</p> : (
                  <>
                    <BigForm action={approveSpendAction.bind(null, e.id)} submit="Approve">
                      <label className="block space-y-1 text-sm"><span>Category (change if wrong)</span>
                        <select name="categoryAccountId" defaultValue={e.categoryAccount.id} className={field}>{q.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                      </label>
                    </BigForm>
                    <BigForm action={rejectSpendAction.bind(null, e.id)} submit="Reject" tone="danger">
                      <label className="block space-y-1 text-sm"><span>Why (kept in the audit log)</span><input name="reason" required minLength={3} className={field} /></label>
                    </BigForm>
                  </>
                )}
              </div>
            </details>
          );
        })}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Cash handed over ({q.handovers.length})</h2>
        {q.handovers.length === 0 ? <EmptyState>Nothing waiting.</EmptyState> : q.handovers.map((h) => (
          <div key={h.id} className="space-y-2 rounded-xl border-2 bg-card p-3">
            <p className="flex justify-between gap-2"><span><span className="font-medium">{h.initiatedBy.displayName}</span> → {h.toAccount.name}<br /><span className="text-sm text-muted-foreground">{formatDateTime(h.createdAt)}{h.note ? ` · ${h.note}` : ""}</span></span><span className="text-lg font-semibold tabular-nums">{formatINR(h.countedPaise, { decimals: 0 })}</span></p>
            {h.status === "DISPUTED" ? <p className="text-sm text-amber-800">Disputed: {h.disputeNote}</p> : null}
            {h.canConfirm ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <BigForm action={confirmHandoverAction.bind(null, h.id, true)} submit="I received this amount" />
                <BigForm action={confirmHandoverAction.bind(null, h.id, false)} submit="Amount is different" tone="default">
                  <input name="note" placeholder="What you actually got" required minLength={3} className={field} />
                </BigForm>
              </div>
            ) : <p className="text-sm text-muted-foreground">Waiting for the receiver to confirm.</p>}
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Cash counts that didn&apos;t match ({q.counts.length})</h2>
        {q.counts.length === 0 ? <EmptyState>All counts matched.</EmptyState> : (
          <ul className="divide-y rounded-xl border-2 bg-card">
            {q.counts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>{c.account.name} · {c.countDate.toISOString().slice(0, 10)} · {c.countedBy.displayName}{c.note ? ` · “${c.note}”` : ""}</span>
                <span className="font-semibold text-destructive tabular-nums">{c.variancePaise < 0 ? "short" : "over"} {formatINR(Math.abs(c.variancePaise), { decimals: 0 })}</span>
              </li>
            ))}
          </ul>
        )}
        {q.counts.length ? <Link href="/manager/accounts/cash" className="text-sm underline">Close the day in Accounts → Cash (settles the difference in the books)</Link> : null}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Guest payments to verify ({receipts.length})</h2>
        {receipts.length === 0 ? <EmptyState>Nothing waiting.</EmptyState> : (
          <ul className="divide-y rounded-lg border bg-card">{receipts.map((r) => <li key={r.id} className="flex justify-between px-4 py-2"><span>{r.method.toLowerCase()} · {formatDateTime(r.receivedAt)}</span><span className="tabular-nums">{formatINR(r.amountPaise)}</span></li>)}</ul>
        )}
        {receipts.length ? <Link href="/manager/payments" className="text-sm underline">Verify in Payments</Link> : null}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Guest requests</h2>
        <ChangeRequests base="/staff" />
      </section>
    </div>
  );
}
