// access: public-system — queries captured without a signed-in user: WhatsApp button clicks on
// the public site, WhatsApp messages from new numbers, and website checkouts that lapsed. Runs as
// the system after strict validation; writes only Enquiry rows (plus a follow-up task).
import "server-only";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import type { Attribution } from "@/lib/attribution";
import { toE164 } from "@/lib/format/phone";
import { staffAlert } from "@/server/notify/bus";

const OPEN = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION"] as const;

async function defaultProperty(db: Db) {
  return db.property.findFirst({ where: { slug: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete", isActive: true }, select: { id: true, organizationId: true } });
}

/**
 * Someone tapped a WhatsApp button on the site. We don't know their number yet, so this is an
 * anonymous query (one per visitor per day) that the first WhatsApp message within two hours
 * fills in. Unmatched clicks are closed after two days.
 */
export async function recordWhatsAppClick(input: { visitorId: string; page: string | null; attribution: Attribution | null; now?: Date }) {
  const db = systemPrisma();
  const p = await defaultProperty(db);
  if (!p || !/^[a-zA-Z0-9-]{8,64}$/.test(input.visitorId)) return { recorded: false };
  const now = input.now ?? new Date();
  const recent = await db.enquiry.findFirst({ where: { organizationId: p.organizationId, visitorId: input.visitorId, createdAt: { gte: new Date(now.getTime() - 86_400_000) } }, select: { id: true } });
  if (recent) return { recorded: false };
  await db.enquiry.create({
    data: {
      organizationId: p.organizationId, propertyId: p.id, channel: "WHATSAPP", sourceDetail: "whatsapp_click", name: "WhatsApp visitor", childAges: [], visitorId: input.visitorId,
      message: input.page ? `Tapped WhatsApp on ${input.page.slice(0, 200)}` : null, utm: JSON.parse(JSON.stringify({ ...(input.attribution ?? { firstTouch: null, lastTouch: null }), page: input.page })),
      flexibleDates: true,
    },
    select: { id: true },
  });
  return { recorded: true };
}

/**
 * A WhatsApp message arrived. A number we already have an open query or a booking for is left
 * alone; otherwise it fills in the latest anonymous click (two hours) or starts a new query.
 */
export async function queryFromWhatsAppMessage(input: { from: string; name?: string | null; text: string; now?: Date }) {
  const db = systemPrisma();
  const p = await defaultProperty(db);
  const phone = toE164(input.from.startsWith("+") ? input.from : `+${input.from}`);
  if (!p || !phone) return { created: false };
  const now = input.now ?? new Date();
  if (/^(STOP|UNSUBSCRIBE|STOP PROMOTIONS)$/i.test(input.text.trim())) return { created: false };
  const open = await db.enquiry.findFirst({ where: { organizationId: p.organizationId, phoneE164: phone, status: { in: [...OPEN] } }, select: { id: true } });
  if (open) return { created: false, enquiryId: open.id };
  const contact = await db.contact.findFirst({ where: { organizationId: p.organizationId, phoneE164: phone, mergedIntoId: null }, select: { id: true, firstName: true, lastName: true } });
  if (contact) {
    const active = await db.booking.count({ where: { contactId: contact.id, status: { in: ["HELD", "AWAITING_PAYMENT", "CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] } } });
    if (active) return { created: false };
  }
  const name = input.name?.trim() || (contact ? `${contact.firstName} ${contact.lastName ?? ""}`.trim() : "WhatsApp guest");
  const click = await db.enquiry.findFirst({
    where: { organizationId: p.organizationId, sourceDetail: "whatsapp_click", phoneE164: null, status: "NEW", createdAt: { gte: new Date(now.getTime() - 2 * 3_600_000) } },
    select: { id: true, message: true }, orderBy: { createdAt: "asc" },
  });
  const text = input.text.slice(0, 1500);
  const e = click
    ? await db.enquiry.update({ where: { id: click.id }, data: { phoneE164: phone, name, contactId: contact?.id ?? null, sourceDetail: "whatsapp_click", message: [click.message, `“${text}”`].filter(Boolean).join("\n") }, select: { id: true } })
    : await db.enquiry.create({ data: { organizationId: p.organizationId, propertyId: p.id, channel: "WHATSAPP", sourceDetail: "whatsapp_message", name, phoneE164: phone, contactId: contact?.id ?? null, childAges: [], message: `“${text}”`, flexibleDates: true }, select: { id: true } });
  await staffAlert(db, { organizationId: p.organizationId, propertyId: p.id }, { kind: "query.new", roles: ["MANAGER"], title: `New WhatsApp query from ${name}`, detail: text.slice(0, 200) }, `query.new:${e.id}`);
  return { created: true, enquiryId: e.id };
}

/**
 * Website checkouts that lapsed (hold expired or payment abandoned) become queries with a
 * follow-up task in an hour, unless the guest booked those dates anyway. Idempotent per booking.
 */
export async function captureAbandonedCheckouts(now = new Date(), lookbackHours = 72) {
  const db = systemPrisma();
  const lapsed = await db.booking.findMany({
    where: { source: "WEBSITE", status: "HOLD_EXPIRED", updatedAt: { gte: new Date(now.getTime() - lookbackHours * 3_600_000) } },
    select: {
      id: true, code: true, organizationId: true, propertyId: true, contactId: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, occasion: true, attribution: true, specialRequests: true,
      contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true } }, bookingUnits: { select: { unit: { select: { name: true } } } },
    },
  });
  let created = 0;
  for (const b of lapsed) {
    const exists = await db.enquiry.findUnique({ where: { organizationId_abandonedBookingId: { organizationId: b.organizationId, abandonedBookingId: b.id } }, select: { id: true } });
    if (exists) continue;
    const bookedAnyway = await db.booking.count({ where: { contactId: b.contactId, id: { not: b.id }, status: { notIn: ["HOLD_EXPIRED", "CANCELLED"] }, checkInDate: { lte: b.checkOutDate }, checkOutDate: { gte: b.checkInDate } } });
    const name = `${b.contact.firstName} ${b.contact.lastName ?? ""}`.trim();
    const due = new Date(now.getTime() + 3_600_000);
    await db.$transaction(async (tx) => {
      const e = await tx.enquiry.create({
        data: {
          organizationId: b.organizationId, propertyId: b.propertyId, contactId: b.contactId, channel: "WEBSITE", sourceDetail: "abandoned_checkout", abandonedBookingId: b.id,
          name, phoneE164: b.contact.phoneE164, email: b.contact.email, checkIn: b.checkInDate, checkOut: b.checkOutDate, adults: b.adults, childAges: b.childAges, queryType: "STAY",
          occasion: b.occasion, productInterest: b.bookingUnits.map((u) => u.unit.name).join(", "), utm: b.attribution ?? undefined,
          message: `Started checkout ${b.code} for ${b.bookingUnits.map((u) => u.unit.name).join(", ")} but didn't pay.${b.specialRequests ? `\n${b.specialRequests}` : ""}`,
          status: bookedAnyway ? "WON" : "NEW", wonAt: bookedAnyway ? now : null, nextFollowUpAt: bookedAnyway ? null : due,
        },
        select: { id: true },
      });
      if (!bookedAnyway) {
        await tx.task.create({
          data: { organizationId: b.organizationId, propertyId: b.propertyId, kind: "FOLLOW_UP", title: `Call back: ${name} left checkout (${b.bookingUnits.map((u) => u.unit.name).join(", ")})`, priority: "HIGH", assigneeRole: "MANAGER", originalDueAt: due, dueAt: due, enquiryId: e.id },
          select: { id: true },
        });
        await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId }, { kind: "query.abandoned", roles: ["MANAGER"], title: `${name} left checkout without paying`, detail: `${b.bookingUnits.map((u) => u.unit.name).join(", ")}, ${b.checkInDate.toISOString().slice(0, 10)} → ${b.checkOutDate.toISOString().slice(0, 10)}. Call back within the hour.` }, `query.abandoned:${e.id}`);
      }
    });
    created += 1;
  }
  return created;
}

/** Follow-ups that just fell due: one reminder each (in-app + WhatsApp to the managers). */
export async function remindFollowUps(now = new Date()) {
  const db = systemPrisma();
  const due = await db.enquiry.findMany({
    where: { status: { in: [...OPEN] }, nextFollowUpAt: { lte: now }, followUpAlertedAt: null },
    select: { id: true, organizationId: true, propertyId: true, name: true, phoneE164: true, nextFollowUpAt: true, assignee: { select: { displayName: true } } },
    take: 200,
  });
  for (const q of due) {
    if (!q.propertyId) continue;
    await db.$transaction(async (tx) => {
      const n = await tx.enquiry.updateMany({ where: { id: q.id, followUpAlertedAt: null }, data: { followUpAlertedAt: now } });
      if (!n.count) return;
      await staffAlert(tx, { organizationId: q.organizationId, propertyId: q.propertyId! }, { kind: "query.follow_up", roles: ["MANAGER"], title: `Follow up now: ${q.name}`, detail: `${q.phoneE164 ?? "no phone yet"}${q.assignee ? ` · ${q.assignee.displayName}` : ""}` }, `followup:${q.id}:${q.nextFollowUpAt!.toISOString()}`);
    });
  }
  return due.length;
}

/** Anonymous WhatsApp clicks nobody wrote from close after two days (so the pipeline stays real). */
export async function closeStaleClicks(now = new Date()) {
  const r = await systemPrisma().enquiry.updateMany({
    where: { sourceDetail: "whatsapp_click", phoneE164: null, status: "NEW", createdAt: { lt: new Date(now.getTime() - 2 * 86_400_000) } },
    data: { status: "EXPIRED", lostAt: now, lostReason: "WhatsApp click with no message" },
  });
  return r.count;
}
