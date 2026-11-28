import "server-only";
import type { Db } from "@/lib/db/scoped";

/**
 * The event bus. Code that changes something calls emit() inside its own transaction, so the
 * event exists if and only if the change committed (transactional outbox). The dispatcher
 * (src/jobs/notifications.ts) turns each event into notifications exactly once; a dedupe key
 * makes re-emitting the same fact harmless (retried webhooks, re-run jobs).
 */
export type EventType =
  | "enquiry.received"
  | "quote.sent"
  | "booking.confirmed"
  | "payment.received"
  | "booking.changed"
  | "booking.cancelled"
  | "change.declined"
  | "refund.processed"
  | "journey.t7" | "journey.t3" | "journey.t1" | "journey.checkin_day" | "journey.thank_you"
  | "marketing.birthday" | "marketing.anniversary" | "marketing.winback"
  | "staff.alert" | "staff.escalation" | "staff.digest";

export type DomainEvent = {
  type: EventType;
  organizationId: string;
  propertyId: string | null;
  bookingId?: string | null;
  contactId?: string | null;
  enquiryId?: string | null;
  data?: Record<string, unknown>;
  /** Same key → same event (emitted once). */
  dedupeKey?: string;
};

export async function emit(db: Db, e: DomainEvent): Promise<boolean> {
  const r = await db.outboxEvent.createMany({
    data: [{
      organizationId: e.organizationId, propertyId: e.propertyId, type: e.type, bookingId: e.bookingId ?? null, contactId: e.contactId ?? null,
      enquiryId: e.enquiryId ?? null, data: JSON.parse(JSON.stringify(e.data ?? {})), dedupeKey: e.dedupeKey ?? null,
    }],
    skipDuplicates: true,
  });
  return r.count > 0;
}

/** Staff alert kinds (in-app + WhatsApp to the roles listed). */
export type StaffAlert = {
  kind: string; title: string; detail: string; roles: ("OWNER_ADMIN" | "MANAGER" | "HOUSEKEEPING" | "KITCHEN")[];
  /** Kitchen never receives amounts: set when `detail` mentions money. */
  hasMoney?: boolean;
  /** Only these people (e.g. the staff member a task is assigned to), instead of everyone in `roles`. */
  membershipIds?: string[];
  /** Where the alert's link opens, under /staff (default: the alerts list). */
  path?: string;
};

export function staffAlert(db: Db, base: { organizationId: string; propertyId: string; bookingId?: string | null }, a: StaffAlert, dedupeKey: string) {
  return emit(db, { type: "staff.alert", ...base, data: a, dedupeKey });
}
