/**
 * Notification jobs (system context). Every step is idempotent and safe to run on several
 * workers at once: events and messages are claimed with FOR UPDATE SKIP LOCKED, a message is
 * marked in-flight before it's sent (a crash mid-send never causes a second send), and every
 * scheduled message carries a dedupe key.
 */
import { systemPrisma } from "@/lib/db/client";
import { addDays, nightsBetween, todayLocal, zonedToInstant } from "@/lib/format/dates";
import { emit } from "@/server/notify/bus";
import { channelsFromEnv, type Channels } from "@/server/notify/channels";
import { persistPlanned, sendNotification } from "@/server/notify/deliver";
import { planEvent, type OutboxRow } from "@/server/notify/plan";
import { gatewayFromEnv, type PaymentGateway } from "@/server/payments/gateway";
import { providerAccountFor, stayAccount } from "@/server/payments/settle";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Every minute: outbox events → queued messages. */
export async function runDispatcher(opts: { limit?: number } = {}) {
  const db = systemPrisma();
  let handled = 0;
  let failed = 0;
  for (let round = 0; round < 10; round++) {
    const ids = await db.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "OutboxEvent" WHERE "processedAt" IS NULL AND "attempts" < 5
      ORDER BY "createdAt" LIMIT ${opts.limit ?? 50}`;
    if (!ids.length) break;
    for (const { id } of ids) {
      try {
        const ok = await db.$transaction(async (tx) => {
          const [e] = await tx.$queryRaw<OutboxRow[]>`
            SELECT "id", "organizationId", "propertyId", "type", "bookingId", "contactId", "enquiryId", "data"
            FROM "OutboxEvent" WHERE "id" = ${id}::uuid AND "processedAt" IS NULL FOR UPDATE SKIP LOCKED`;
          if (!e) return false; // another worker has it
          const planned = await planEvent(tx, e);
          await persistPlanned(tx, e, planned);
          await tx.outboxEvent.update({ where: { id }, data: { processedAt: new Date(), attempts: { increment: 1 }, error: null }, select: { id: true } });
          return true;
        }, { timeout: 30_000 });
        if (ok) handled++;
      } catch (err) {
        failed++;
        await db.outboxEvent.update({ where: { id }, data: { attempts: { increment: 1 }, error: (err instanceof Error ? err.message : String(err)).slice(0, 500) }, select: { id: true } });
        console.error(`[notify] event ${id} failed`, err);
      }
    }
  }
  return { handled, failed };
}

/** Every minute: deliver what's due. */
export async function runSender(opts: { now?: Date; channels?: Channels; limit?: number } = {}) {
  const now = opts.now ?? new Date();
  const ch = opts.channels ?? channelsFromEnv();
  const db = systemPrisma();
  const out = { sent: 0, failed: 0, retry: 0, fallback: 0, skipped: 0 };
  for (let round = 0; round < 10; round++) {
    const claimed = await db.$queryRaw<{ id: string }[]>`
      UPDATE "Notification" SET "state" = 'UNKNOWN', "attempts" = "attempts" + 1, "updatedAt" = now()
      WHERE "id" IN (
        SELECT "id" FROM "Notification" WHERE "state" = 'QUEUED' AND "scheduledFor" <= ${now}
        ORDER BY "scheduledFor" LIMIT ${opts.limit ?? 50} FOR UPDATE SKIP LOCKED)
      RETURNING "id"`;
    if (!claimed.length) break;
    for (const { id } of claimed) out[await sendNotification(db, id, ch, now)]++;
  }
  return out;
}

/** Dispatch and deliver now (used after webhooks/actions so guests don't wait for the next minute). */
export async function flushNotifications(opts: { now?: Date; channels?: Channels } = {}) {
  const d = await runDispatcher();
  const s = await runSender(opts);
  return { ...d, ...s };
}

/** Every 5 minutes: alerts nobody acknowledged within the property's escalation time go to the manager. */
export async function runEscalations(opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const db = systemPrisma();
  const props = await db.property.findMany({ where: { isActive: true }, select: { id: true, organizationId: true } });
  let escalated = 0;
  for (const p of props) {
    const info = await db.guestInfo.findUnique({ where: { propertyId: p.id }, select: { alertEscalationMinutes: true } });
    const cutoff = new Date(now.getTime() - (info?.alertEscalationMinutes ?? 60) * 60_000);
    const late = await db.notification.findMany({
      where: { propertyId: p.id, channel: "IN_APP", ackRequired: true, acknowledgedAt: null, escalatedAt: null, createdAt: { lte: cutoff }, state: { in: ["SENT", "DELIVERED", "READ"] } },
      select: { id: true, bookingId: true }, take: 200,
    });
    for (const n of late) {
      await db.$transaction(async (tx) => {
        const r = await tx.notification.updateMany({ where: { id: n.id, escalatedAt: null, acknowledgedAt: null }, data: { escalatedAt: now } });
        if (!r.count) return;
        await emit(tx, { type: "staff.escalation", organizationId: p.organizationId, propertyId: p.id, bookingId: n.bookingId, data: { notificationId: n.id, at: now.toISOString() }, dedupeKey: `escalation:${n.id}` });
        escalated++;
      });
    }
  }
  return { escalated };
}

/** Hourly: at the property's digest hour (8 am), each staff member gets their role's digest, once a day. */
export async function runDigest(opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const db = systemPrisma();
  const props = await db.property.findMany({ where: { isActive: true }, select: { id: true, organizationId: true, timezone: true } });
  let queued = 0;
  for (const p of props) {
    const info = await db.guestInfo.findUnique({ where: { propertyId: p.id }, select: { digestHour: true } });
    const today = todayLocal(p.timezone, now);
    if (now < zonedToInstant(today, `${String(info?.digestHour ?? 8).padStart(2, "0")}:00`, p.timezone)) continue;
    const members = await db.membership.findMany({
      where: { organizationId: p.organizationId, status: "ACTIVE", role: { baseRole: { in: ["OWNER_ADMIN", "MANAGER", "HOUSEKEEPING", "KITCHEN"] } }, OR: [{ role: { baseRole: "OWNER_ADMIN" } }, { membershipProperties: { some: { propertyId: p.id } } }] },
      select: { id: true },
    });
    for (const m of members) {
      if (await emit(db, { type: "staff.digest", organizationId: p.organizationId, propertyId: p.id, data: { membershipId: m.id, date: today }, dedupeKey: `digest:${m.id}:${today}` })) queued++;
    }
  }
  return { queued };
}

/**
 * Hourly: the guest journey. T−7: balance link (Razorpay payment link, created here) + arrival
 * form; T−3: reminder if anything is pending; T−1: getting here; check-in day: welcome at
 * check-in time; the day after check-out: thank you + review + rebook. Each once per booking.
 */
export async function runGuestJourney(opts: { now?: Date; gateway?: PaymentGateway | null } = {}) {
  const now = opts.now ?? new Date();
  const gateway = opts.gateway === undefined ? gatewayFromEnv() : opts.gateway;
  const db = systemPrisma();
  const props = await db.property.findMany({ where: { isActive: true }, select: { id: true, organizationId: true, timezone: true, balanceLinkDaysBefore: true, balanceReminderDays: true, checkInTime: true } });
  const out = { t7: 0, t3: 0, t1: 0, checkin: 0, thanks: 0, links: 0 };
  for (const p of props) {
    const today = todayLocal(p.timezone, now);
    const firstReminder = Math.max(1, ...p.balanceReminderDays.filter((d) => d < p.balanceLinkDaysBefore && d > 1), 1);
    const upcoming = await db.booking.findMany({
      where: { propertyId: p.id, status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] }, checkInDate: { gte: new Date(`${today}T00:00:00Z`), lte: new Date(`${addDays(today, p.balanceLinkDaysBefore)}T00:00:00Z`) } },
      select: { id: true, code: true, status: true, checkInDate: true, contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true } } },
    });
    const base = { organizationId: p.organizationId, propertyId: p.id };
    for (const b of upcoming) {
      const days = nightsBetween(today, iso(b.checkInDate));
      if (b.status !== "CHECKED_IN" && days > firstReminder && days <= p.balanceLinkDaysBefore) {
        if (gateway) out.links += await ensureBalanceLink(b, p, gateway);
        if (await emit(db, { ...base, type: "journey.t7", bookingId: b.id, dedupeKey: `journey.t7:${b.id}` })) out.t7++;
      } else if (b.status !== "CHECKED_IN" && days > 1 && days <= firstReminder) {
        if (gateway) out.links += await ensureBalanceLink(b, p, gateway);
        if (await emit(db, { ...base, type: "journey.t3", bookingId: b.id, dedupeKey: `journey.t3:${b.id}` })) out.t3++;
      } else if (b.status !== "CHECKED_IN" && days === 1) {
        if (await emit(db, { ...base, type: "journey.t1", bookingId: b.id, dedupeKey: `journey.t1:${b.id}` })) out.t1++;
      } else if (days === 0) {
        const at = zonedToInstant(today, p.checkInTime, p.timezone);
        if (await emit(db, { ...base, type: "journey.checkin_day", bookingId: b.id, data: { scheduledFor: at.toISOString() }, dedupeKey: `journey.checkin:${b.id}` })) out.checkin++;
      }
    }
    // Review request: [1] day after the guest actually left (an early departure counts from the
    // day they left, not the planned check-out). Guest info → reviewRequestDelayDays.
    const delay = (await db.guestInfo.findUnique({ where: { propertyId: p.id }, select: { reviewRequestDelayDays: true } }))?.reviewRequestDelayDays ?? 1;
    const leftOn = addDays(today, -delay);
    const dayStart = zonedToInstant(leftOn, "00:00", p.timezone), dayEnd = zonedToInstant(addDays(leftOn, 1), "00:00", p.timezone);
    const left = await db.booking.findMany({
      where: {
        propertyId: p.id, status: { in: ["CHECKED_OUT", "CLOSED"] }, review: null, importedHistory: false,
        OR: [{ actualDepartureAt: { gte: dayStart, lt: dayEnd } }, { actualDepartureAt: null, checkOutDate: new Date(`${leftOn}T00:00:00Z`) }],
      },
      select: { id: true },
    });
    for (const b of left) {
      const at = zonedToInstant(today, "10:00", p.timezone); // already past: goes out on the next send run
      if (await emit(db, { ...base, type: "journey.thank_you", bookingId: b.id, data: { scheduledFor: at.toISOString() }, dedupeKey: `journey.thanks:${b.id}` })) out.thanks++;
    }
  }
  return out;
}

/** One Razorpay payment link for the balance per booking (re-made only if the amount changed). */
async function ensureBalanceLink(
  b: { id: string; code: string; checkInDate: Date; contact: { firstName: string; lastName: string | null; phoneE164: string | null; email: string | null } },
  p: { id: string; organizationId: string },
  gateway: PaymentGateway,
): Promise<number> {
  const db = systemPrisma();
  return db.$transaction(async (tx) => {
    const acct = await stayAccount(tx, b.id);
    if (acct.balancePaise < 100) return 0;
    const existing = await tx.paymentIntent.findFirst({ where: { bookingId: b.id, kind: "BALANCE", paymentLinkId: { not: null }, status: { in: ["CREATED", "PENDING"] }, amountPaise: acct.balancePaise }, select: { id: true } });
    if (existing) return 0;
    const account = await providerAccountFor(tx, p.id, gateway);
    const expires = new Date(`${iso(b.checkInDate)}T18:29:00Z`);
    const g = await gateway.createPaymentLink({
      amountPaise: acct.balancePaise, referenceId: `${b.code}-BAL-${acct.balancePaise}`, description: `Balance for your FarmFete stay ${b.code}`,
      customer: { name: [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "), contact: b.contact.phoneE164, email: b.contact.email },
      expireBy: expires, callbackUrl: `${siteUrl()}/guest/b/${b.code}`, notes: { booking: b.code, kind: "balance" },
      notify: false, // our own T−7 message carries the link
    });
    await tx.paymentIntent.create({
      data: {
        organizationId: p.organizationId, propertyId: p.id, bookingId: b.id, providerAccountId: account.id, amountPaise: acct.balancePaise,
        purpose: "STAY", kind: "BALANCE", providerOrderId: g.id, paymentLinkId: g.id, shortUrl: g.short_url, status: "CREATED", expiresAt: expires,
      },
    });
    return 1;
  }, { timeout: 30_000 });
}

/**
 * Daily: optional marketing — birthday and anniversary wishes, and a win-back six months
 * after a guest's last stay. Off unless switched on (Guest info), per-template switches
 * apply, and opted-out guests are skipped (logged with the reason). Sent at 10:00.
 */
export async function runMarketing(opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const db = systemPrisma();
  const props = await db.property.findMany({ where: { isActive: true }, select: { id: true, organizationId: true, timezone: true } });
  let queued = 0;
  for (const p of props) {
    const info = await db.guestInfo.findUnique({ where: { propertyId: p.id }, select: { marketingEnabled: true } });
    if (!info?.marketingEnabled) continue;
    const today = todayLocal(p.timezone, now);
    const md = today.slice(5);
    const at = zonedToInstant(today, "10:00", p.timezone).toISOString();
    const stayed = { bookings: { some: { propertyId: p.id, status: { in: ["CHECKED_OUT", "CLOSED"] as ("CHECKED_OUT" | "CLOSED")[] } } } };
    const people = await db.$queryRaw<{ id: string; kind: string }[]>`
      SELECT c."id", 'birthday' AS kind FROM "Contact" c WHERE c."organizationId" = ${p.organizationId}::uuid AND c."deletedAt" IS NULL AND to_char(c."birthday", 'MM-DD') = ${md}
      UNION ALL
      SELECT c."id", 'anniversary' FROM "Contact" c WHERE c."organizationId" = ${p.organizationId}::uuid AND c."deletedAt" IS NULL AND to_char(c."anniversary", 'MM-DD') = ${md}`;
    for (const r of people) {
      if (!(await db.contact.count({ where: { id: r.id, ...stayed } }))) continue; // past guests only
      if (await emit(db, { type: r.kind === "birthday" ? "marketing.birthday" : "marketing.anniversary", organizationId: p.organizationId, propertyId: p.id, contactId: r.id, data: { scheduledFor: at }, dedupeKey: `marketing.${r.kind}:${r.id}:${today.slice(0, 4)}` })) queued++;
    }
    // Win-back: last stay ended 180–186 days ago, nothing booked since.
    const lapsed = await db.booking.findMany({
      where: { propertyId: p.id, status: { in: ["CHECKED_OUT", "CLOSED"] }, checkOutDate: { gte: new Date(`${addDays(today, -186)}T00:00:00Z`), lte: new Date(`${addDays(today, -180)}T00:00:00Z`) } },
      select: { id: true, contactId: true, checkOutDate: true },
    });
    for (const b of lapsed) {
      const since = await db.booking.count({ where: { contactId: b.contactId, id: { not: b.id }, status: { notIn: ["HOLD_EXPIRED", "CANCELLED"] }, checkInDate: { gt: b.checkOutDate } } });
      if (since) continue;
      if (await emit(db, { type: "marketing.winback", organizationId: p.organizationId, propertyId: p.id, contactId: b.contactId, data: { scheduledFor: at }, dedupeKey: `marketing.winback:${b.id}` })) queued++;
    }
  }
  return { queued };
}

export const NOTIFICATION_JOBS = {
  "notify-dispatch": { everyMinutes: 1, run: () => runDispatcher() },
  "notify-send": { everyMinutes: 1, run: () => runSender() },
  "notify-escalate": { everyMinutes: 5, run: () => runEscalations() },
  "notify-digest": { everyMinutes: 60, run: () => runDigest() },
  "guest-journey": { everyMinutes: 60, run: () => runGuestJourney() },
  "marketing": { everyMinutes: 1440, run: () => runMarketing() },
} as const;
