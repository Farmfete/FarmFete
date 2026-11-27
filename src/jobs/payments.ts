/**
 * Payment jobs (system context: they act for the property, not a user). Run daily/every few
 * minutes by src/jobs/worker.ts or /api/cron/<job>. Each is idempotent: receipts are unique
 * per payment and alerts carry dedupe keys. (Balance links go out with the guest journey, src/jobs/notifications.ts.)
 */
import { systemPrisma } from "@/lib/db/client";
import { addDays, todayLocal } from "@/lib/format/dates";
import { gatewayFromEnv, type PaymentGateway } from "@/server/payments/gateway";
import { reconcileOrder } from "@/server/payments/checkout";
import { recordGatewayReceipt, settleBooking, stayAccount } from "@/server/payments/settle";
import { staffAlert } from "@/server/notify/bus";


/** Every 5 minutes: ask Razorpay about checkout orders still open (a lost webhook can't strand a paid guest). */
export async function runPaymentReconcile(opts: { now?: Date; gateway?: PaymentGateway | null } = {}) {
  const now = opts.now ?? new Date();
  const gateway = opts.gateway === undefined ? gatewayFromEnv() : opts.gateway;
  if (!gateway) return { checked: 0, recorded: 0 };
  const open = await systemPrisma().paymentIntent.findMany({
    where: {
      kind: { in: ["CHECKOUT", "BALANCE", "CHANGE"] }, paymentLinkId: null, status: { in: ["CREATED", "PENDING", "FAILED"] },
      createdAt: { gte: new Date(now.getTime() - 2 * 86_400_000), lte: new Date(now.getTime() - 60_000) },
    },
    select: { providerOrderId: true },
    take: 100,
  });
  let recorded = 0;
  for (const i of open) recorded += (await reconcileOrder(i.providerOrderId, { now, gateway })).recorded;
  // Payment links (staff-sent): ask Razorpay what was paid on each still-open link.
  const links = await systemPrisma().paymentIntent.findMany({
    where: { paymentLinkId: { not: null }, status: { in: ["CREATED", "PENDING"] }, createdAt: { gte: new Date(now.getTime() - 14 * 86_400_000), lte: new Date(now.getTime() - 60_000) } },
    select: { id: true, paymentLinkId: true, bookingId: true }, take: 100,
  });
  for (const l of links) {
    try {
      const g = await gateway.fetchPaymentLink(l.paymentLinkId!);
      for (const p of g.payments.filter((x) => x.status === "captured")) {
        const r = await systemPrisma().$transaction(async (tx) => {
          const res = await recordGatewayReceipt(tx, { intentId: l.id, paymentId: p.payment_id, amountPaise: p.amount, at: p.created_at ? new Date(p.created_at * 1000) : now });
          if (!res.duplicate) await settleBooking(tx, l.bookingId, { now, trigger: "payments.reconcile_link" });
          return res;
        }, { timeout: 20_000 });
        if (!r.duplicate) recorded++;
      }
    } catch (e) {
      console.error("[payments] link reconcile failed", l.paymentLinkId, e);
    }
  }
  const stuck = await paidButNotConfirmed(now);
  // Abandoned orders stop being checked after two days.
  await systemPrisma().paymentIntent.updateMany({
    where: { status: { in: ["CREATED", "PENDING"] }, paymentLinkId: null, createdAt: { lt: new Date(now.getTime() - 2 * 86_400_000) } },
    data: { status: "EXPIRED" },
  });
  return { checked: open.length + links.length, recorded, stuck };
}

/**
 * Money captured but the booking still isn't confirmed (a crash between the receipt and the
 * confirmation, dates taken meanwhile, a hold that lapsed): try to settle again, and tell the
 * Owner and Manager about whatever is still stuck after 10 minutes. Once per booking.
 */
export async function paidButNotConfirmed(now = new Date()) {
  const db = systemPrisma();
  const rows = await db.receipt.findMany({
    where: { status: "VERIFIED", method: "GATEWAY", purpose: { not: "SECURITY_DEPOSIT" }, receivedAt: { gte: new Date(now.getTime() - 7 * 86_400_000), lte: new Date(now.getTime() - 10 * 60_000) }, receiptAllocations: { some: { booking: { status: { in: ["AWAITING_PAYMENT", "HELD", "HOLD_EXPIRED", "PAYMENT_CONFLICT"] } } } } },
    select: { amountPaise: true, providerTxnId: true, receiptAllocations: { select: { booking: { select: { id: true, code: true, status: true, organizationId: true, propertyId: true } } }, take: 1 } },
    take: 50,
  });
  let alerted = 0;
  for (const r of rows) {
    const b = r.receiptAllocations[0]?.booking;
    if (!b) continue;
    const s = await db.$transaction((tx) => settleBooking(tx, b.id, { now, trigger: "payments.stuck_check" }), { timeout: 20_000 });
    if (s.status === "CONFIRMED") continue;
    await staffAlert(db, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id }, {
      kind: "payment.paid_not_confirmed", roles: ["OWNER_ADMIN", "MANAGER"], hasMoney: true, title: `${b.code}: paid online but not confirmed`,
      detail: `Razorpay payment ${r.providerTxnId ?? ""} of ₹${(r.amountPaise / 100).toLocaleString("en-IN")} is in, but the booking is ${s.status.replace(/_/g, " ").toLowerCase()}. Move it to free dates or refund the guest.`,
    }, `paid-not-confirmed:${b.id}`);
    alerted++;
  }
  return alerted;
}

/**
 * Daily: the pre-arrival form opens [5] days before check-in; bookings move to PRE_ARRIVAL.
 * (The guest is told by the journey messages: T−7 carries the form link.) Arrivals with money
 * owed raise a "collect on arrival" alert.
 */
export async function runPreArrival(opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const db = systemPrisma();
  const properties = await db.property.findMany({ where: { isActive: true }, select: { id: true, organizationId: true, timezone: true, preArrivalOpensDays: true } });
  let opened = 0;
  for (const p of properties) {
    const today = todayLocal(p.timezone, now);
    const due = await db.booking.findMany({
      where: { propertyId: p.id, status: "CONFIRMED", checkInDate: { gte: new Date(`${today}T00:00:00Z`), lte: new Date(`${addDays(today, p.preArrivalOpensDays)}T00:00:00Z`) } },
      select: { id: true, code: true, contactId: true, checkInDate: true },
    });
    for (const b of due) {
      await db.$transaction(async (tx) => {
        const moved = await tx.booking.updateMany({ where: { id: b.id, status: "CONFIRMED" }, data: { status: "PRE_ARRIVAL" } });
        if (!moved.count) return;
        await tx.bookingStatusHistory.createMany({ data: [{ organizationId: p.organizationId, propertyId: p.id, bookingId: b.id, fromStatus: "CONFIRMED", toStatus: "PRE_ARRIVAL", trigger: "jobs.pre_arrival" }] });
        opened++;
      });
    }
    // Arriving today with money still owed: the caretaker collects it (alert once per booking).
    const owing = await db.booking.findMany({
      where: { propertyId: p.id, status: { in: ["CONFIRMED", "PRE_ARRIVAL"] }, paymentState: { in: ["UNPAID", "PARTIALLY_PAID"] }, checkInDate: new Date(`${today}T00:00:00Z`) },
      select: { id: true, code: true },
    });
    for (const b of owing) {
      await db.$transaction(async (tx) => {
        const acct = await stayAccount(tx, b.id);
        if (acct.balancePaise <= 0) return;
        await staffAlert(tx, { organizationId: p.organizationId, propertyId: p.id, bookingId: b.id }, {
          kind: "balance.collect_on_arrival", title: "Collect on arrival", hasMoney: true, roles: ["HOUSEKEEPING", "MANAGER"],
          detail: `${b.code} arrives today with ${Math.round(acct.balancePaise / 100).toLocaleString("en-IN")} rupees still due.`,
        }, `balance.collect:${b.id}`);
      });
    }
  }
  return { opened };
}

export const PAYMENT_JOBS = {
  "payments-reconcile": { everyMinutes: 5, run: () => runPaymentReconcile() },
  "pre-arrival": { everyMinutes: 60, run: () => runPreArrival() },
} as const;
