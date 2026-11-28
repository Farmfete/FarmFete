import "server-only";
import { ensureReviewInvite } from "@/server/reviews/core";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db/scoped";
import { addDays, nightsBetween } from "@/lib/format/dates";
import type { Vars } from "@/lib/notify/render";
import { TEMPLATE_BY_KEY, type Channel } from "@/lib/notify/templates";
import { searchAvailability } from "@/server/availability/engine";
import { priceStay } from "@/server/pricing/quote";
import type { BaseRoleKey } from "@/lib/access/catalogue";
import { bookingVars, changesText, partyText, diffSnapshots, guestInfoFor, inr, longDate, siteUrl, staffBookingVars, type BookingSnapshot, type Change, type Role } from "./vars";

/**
 * Event → notifications. Each handler decides who hears about an event, on which channels,
 * with which template and variables. Nothing is sent here: rows are queued in the send log
 * (Notification) and the sender delivers them. Suppressed messages (template switched off,
 * guest opted out) are logged too, with the reason.
 */

export type Planned = {
  audience: "guest" | "staff";
  templateKey: string;
  channel: Channel;
  recipient: string;
  contactId?: string | null;
  membershipId?: string | null;
  vars: Vars;
  ackRequired?: boolean;
  scheduledFor?: Date;
  attach?: { kind: "bill" | "receipt"; receiptId?: string };
  suppressedReason?: string;
};

export type OutboxRow = { id: string; organizationId: string; propertyId: string | null; type: string; bookingId: string | null; contactId: string | null; enquiryId: string | null; data: unknown };

// ── templates: on/off and the text in force ────────────────────────────────

export type ResolvedTemplate = {
  key: string; channel: Channel; enabled: boolean; version: number | null; subject: string | null; body: string;
  whatsapp: { name: string; language: string; params: string[]; approved: boolean } | null;
};

export async function resolveTemplate(db: Db, organizationId: string, key: string, channel: Channel): Promise<ResolvedTemplate | null> {
  const def = TEMPLATE_BY_KEY[key];
  const row = await db.notificationTemplate.findFirst({ where: { organizationId, key, channel, locale: "en" }, orderBy: { version: "desc" } });
  const d = def?.defaults[channel];
  if (!row && !d) return null;
  const wa = channel === "WHATSAPP"
    ? { name: row?.providerTemplateName ?? def?.whatsapp?.name ?? key.replace(/\W+/g, "_"), language: row?.providerLanguage ?? "en", params: row?.providerParams.length ? row.providerParams : def?.whatsapp?.params ?? [], approved: row?.providerApproval === "approved" }
    : null;
  return {
    key, channel, enabled: row ? row.isActive : (def?.enabledByDefault ?? false), version: row?.version ?? null,
    subject: row ? row.subject : d?.subject ?? null, body: row ? row.body : d!.body, whatsapp: wa,
  };
}

// ── recipients ──────────────────────────────────────────────────────────────

export type StaffRecipient = { membershipId: string; name: string; role: Role; phone: string | null; email: string | null };

export async function staffRecipients(db: Db, organizationId: string, propertyId: string, roles: Role[]): Promise<StaffRecipient[]> {
  const want = [...new Set<BaseRoleKey>(["OWNER_ADMIN", ...roles])];
  const members = await db.membership.findMany({
    where: {
      organizationId, status: "ACTIVE", role: { baseRole: { in: want } },
      OR: [{ role: { baseRole: "OWNER_ADMIN" } }, { membershipProperties: { some: { propertyId } } }],
    },
    select: { id: true, displayName: true, phone: true, role: { select: { baseRole: true } }, user: { select: { email: true, phone: true } } },
    orderBy: { displayName: "asc" },
  });
  return members.map((m) => ({ membershipId: m.id, name: m.displayName, role: m.role.baseRole as Role, phone: m.phone ?? m.user.phone ?? null, email: m.user.email ?? null }));
}

const staffLink = (r: { role: Role }, path = "") => `${siteUrl()}/${r.role === "OWNER_ADMIN" ? "admin" : "staff"}/alerts${path}`;

function guestChannels(key: string, to: { email: string | null; phone: string | null }, vars: Vars, extra: Partial<Planned> = {}): Planned[] {
  const def = TEMPLATE_BY_KEY[key];
  const out: Planned[] = [];
  if (to.email && def.channels.includes("EMAIL")) out.push({ audience: "guest", templateKey: key, channel: "EMAIL", recipient: to.email, vars, ...extra });
  if (to.phone && def.channels.includes("WHATSAPP")) out.push({ audience: "guest", templateKey: key, channel: "WHATSAPP", recipient: to.phone, vars, ...extra, attach: undefined });
  return out;
}

function staffChannels(key: string, people: StaffRecipient[], varsFor: (p: StaffRecipient) => Vars, opts: { ack?: boolean; whatsapp?: boolean; email?: boolean } = {}): Planned[] {
  const out: Planned[] = [];
  for (const p of people) {
    const vars = varsFor(p);
    out.push({ audience: "staff", templateKey: key, channel: "IN_APP", recipient: p.membershipId, membershipId: p.membershipId, vars, ackRequired: !!opts.ack });
    if (opts.whatsapp !== false && p.phone) out.push({ audience: "staff", templateKey: key, channel: "WHATSAPP", recipient: p.phone, membershipId: p.membershipId, vars });
    if (opts.email && p.email && (p.role === "OWNER_ADMIN" || p.role === "MANAGER")) out.push({ audience: "staff", templateKey: key, channel: "EMAIL", recipient: p.email, membershipId: p.membershipId, vars });
  }
  return out;
}

/** A shared staff WhatsApp number (Guest info settings) gets one copy of each staff alert. */
async function sharedStaffNumber(db: Db, propertyId: string, key: string, vars: Vars): Promise<Planned[]> {
  const info = await guestInfoFor(db, propertyId);
  return info?.staffAlertsWhatsappE164 ? [{ audience: "staff", templateKey: key, channel: "WHATSAPP", recipient: info.staffAlertsWhatsappE164, vars }] : [];
}

// ── marketing consent ───────────────────────────────────────────────────────

export function unsubscribeToken(contactId: string) {
  const secret = process.env.NOTIFY_SIGNING_SECRET || process.env.CRON_SECRET || "dev-only";
  return `${contactId}.${createHmac("sha256", secret).update(`unsubscribe:${contactId}`).digest("base64url").slice(0, 22)}`;
}

async function optedOut(db: Db, contactId: string, channel: Channel): Promise<boolean> {
  const purpose = channel === "EMAIL" ? "MARKETING_EMAIL" : "MARKETING_WHATSAPP";
  const last = await db.contactConsent.findFirst({ where: { contactId, purpose }, orderBy: { capturedAt: "desc" }, select: { state: true } });
  return last?.state === "WITHDRAWN" || last?.state === "DENIED";
}

// ── handlers ────────────────────────────────────────────────────────────────

const roleOrder: Role[] = ["OWNER_ADMIN", "MANAGER", "HOUSEKEEPING", "KITCHEN"];

export async function planEvent(db: Db, e: OutboxRow): Promise<Planned[]> {
  const data = (e.data ?? {}) as Record<string, unknown>;
  const prop = e.propertyId;
  switch (e.type) {
    case "enquiry.received": {
      const q = await db.enquiry.findUniqueOrThrow({ where: { id: e.enquiryId! }, select: { name: true, email: true, phoneE164: true, checkIn: true, checkOut: true, adults: true, childAges: true, propertyId: true } });
      const info = q.propertyId ? await guestInfoFor(db, q.propertyId) : null;
      let dates = "";
      let availability = "";
      if (q.checkIn && q.checkOut && q.propertyId) {
        const ci = q.checkIn.toISOString().slice(0, 10);
        const co = q.checkOut.toISOString().slice(0, 10);
        dates = `${longDate(ci)} to ${longDate(co)}`;
        const free = (await searchAvailability(db, { propertyId: q.propertyId, window: { checkIn: ci, checkOut: co }, guests: Math.max(1, q.adults ?? 2), onlySellable: true })).filter((r) => r.available);
        const priced: string[] = [];
        for (const r of free) {
          try {
            const { quote } = await priceStay(db, { propertyId: q.propertyId, unitId: r.unitId, channel: "DIRECT", checkIn: ci, checkOut: co, adults: Math.max(1, q.adults ?? 2), childAges: q.childAges, actor: "guest" });
            if (quote.bookable) priced.push(`${r.name} (${inr(quote.totalPaise)} for ${nightsBetween(ci, co)} night${nightsBetween(ci, co) === 1 ? "" : "s"})`);
          } catch { /* not priceable: skip */ }
        }
        availability = priced.length ? `free: ${priced.join(", ")}` : "we're full on those dates, but we'll suggest the nearest free ones";
      }
      const vars: Vars = { guest_name: q.name.split(/\s+/)[0], property_name: "FarmFete", enquiry_dates: dates, availability, brochure_link: info?.brochureUrl ?? `${siteUrl()}/stay` };
      return guestChannels("guest.enquiry_received", { email: q.email, phone: q.phoneE164 }, vars);
    }

    case "quote.sent": {
      const q = await db.quote.findUniqueOrThrow({
        where: { id: String(data.quoteId) },
        select: { startAt: true, endAt: true, adults: true, childAges: true, totalPaise: true, validUntil: true, inputs: true, contactId: true, quoteLines: { select: { description: true, amountPaise: true, kind: true }, orderBy: { sortOrder: "asc" } }, enquiry: { select: { name: true, email: true, phoneE164: true } } },
      });
      const cfg = (q.inputs as { input?: { checkIn?: string; checkOut?: string }; config?: { unit?: { name?: string } } }) ?? {};
      const ci = cfg.input?.checkIn ?? q.startAt.toISOString().slice(0, 10);
      const co = cfg.input?.checkOut ?? q.endAt.toISOString().slice(0, 10);
      const contact = q.contactId ? await db.contact.findUnique({ where: { id: q.contactId }, select: { firstName: true, email: true, phoneE164: true } }) : null;
      const to = { email: (data.email as string | null | undefined) ?? contact?.email ?? q.enquiry?.email ?? null, phone: contact?.phoneE164 ?? q.enquiry?.phoneE164 ?? null };
      const channels = (data.channels as string[] | undefined) ?? ["EMAIL", "WHATSAPP"];
      const vars: Vars = {
        guest_name: (contact?.firstName ?? q.enquiry?.name ?? "there").split(/\s+/)[0], property_name: "FarmFete",
        quote_units: cfg.config?.unit?.name ?? "Your stay", quote_dates: `${longDate(ci)} to ${longDate(co)}`, quote_guests: partyText(q.adults, q.childAges),
        quote_lines: q.quoteLines.map((l) => `${l.description}: ${inr(l.amountPaise)}`).join("\n"), quote_total: inr(q.totalPaise),
        quote_valid_until: longDate(q.validUntil.toISOString().slice(0, 10)),
        pay_now_link: typeof data.payLink === "string" ? data.payLink : "", pay_now_amount: typeof data.payAmountPaise === "number" ? inr(data.payAmountPaise) : "",
      };
      return guestChannels("guest.quote", { email: channels.includes("EMAIL") ? to.email : null, phone: channels.includes("WHATSAPP") ? to.phone : null }, vars, { contactId: q.contactId ?? undefined });
    }

    case "booking.confirmed": {
      const v = await bookingVars(db, e.bookingId!);
      const guest = guestChannels("guest.booking_confirmed", { email: v._email, phone: v._phone }, stripPrivate(v), { contactId: v._contactId, attach: { kind: "bill" } });
      const s = await staffBookingVars(db, e.bookingId!);
      const snap = data.snapshot as BookingSnapshot | undefined;
      const roles: Role[] = ["MANAGER", "HOUSEKEEPING", ...(snap?.hasMeals || snap?.kitchenAddOns ? (["KITCHEN"] as Role[]) : [])];
      const people = await staffRecipients(db, e.organizationId, prop!, roles);
      const staff = staffChannels("staff.new_booking", people, (p) => ({ ...s, link: staffLink(p) }));
      return [...guest, ...staff, ...(await sharedStaffNumber(db, prop!, "staff.new_booking", { ...s, link: `${siteUrl()}/staff/today` }))];
    }

    case "payment.received": {
      const v = await bookingVars(db, e.bookingId!);
      const vars = { ...stripPrivate(v), amount: inr(Number(data.amountPaise ?? 0)), receipt_number: String(data.receiptNumber ?? "") };
      return guestChannels("guest.payment_received", { email: v._email, phone: v._phone }, vars, { contactId: v._contactId, attach: { kind: "receipt", receiptId: String(data.receiptId) } });
    }

    case "booking.changed":
    case "booking.cancelled": {
      const cancelled = e.type === "booking.cancelled";
      const before = data.before as BookingSnapshot | undefined;
      const after = data.after as BookingSnapshot | undefined;
      const changes: Change[] = cancelled
        ? [{ field: "status", label: "Booking", from: "confirmed", to: "CANCELLED", roles: ["MANAGER", "HOUSEKEEPING", ...((before?.hasMeals ? ["KITCHEN"] : []) as Role[])] }]
        : before && after ? diffSnapshots(before, after)
        // changes worked out by the caller (extra plates, add-ons on the spot)
        : Array.isArray(data.changes) ? (data.changes as Change[]) : [];
      const out: Planned[] = [];
      if (changes.length) {
        const roles = [...new Set(changes.flatMap((c) => c.roles))];
        const people = await staffRecipients(db, e.organizationId, prop!, roles);
        const s = await staffBookingVars(db, e.bookingId!);
        for (const p of people) {
          // The owner sees everything; others see the changes for their role. Kitchen never sees amounts.
          const mine = changes.filter((c) => (p.role === "OWNER_ADMIN" || c.roles.includes(p.role)) && !(c.money && p.role === "KITCHEN"));
          if (!mine.length) continue;
          out.push(...staffChannels("staff.change", [p], () => ({ ...s, changes: changesText(mine), link: staffLink(p) }), { ack: true }));
        }
        out.push(...(await sharedStaffNumber(db, prop!, "staff.change", { ...s, changes: changesText(changes.filter((c) => !c.money)), link: `${siteUrl()}/staff/alerts` })));
      }
      // The guest hears about changes a manager approved or made, and about cancellations; not about their own form edits.
      if (cancelled || data.source === "change_approved" || data.source === "staff") {
        const v = await bookingVars(db, e.bookingId!);
        const refund = Number(data.refundPaise ?? 0);
        const refundStatus = refund > 0 ? (data.refundQueued ? "being approved, then sent to your original payment (5–7 working days)" : "sent to your original payment; it takes 5–7 working days to show") : "";
        const vars: Vars = { ...stripPrivate(v), changes: changesText(changes), note: String(data.note ?? ""), refund_amount: refund > 0 ? inr(refund) : "", refund_status: refundStatus };
        out.push(...guestChannels(cancelled ? "guest.booking_cancelled" : "guest.booking_updated", { email: v._email, phone: v._phone }, vars, { contactId: v._contactId }));
      }
      return out;
    }

    case "change.declined": {
      const v = await bookingVars(db, e.bookingId!);
      return guestChannels("guest.change_declined", { email: v._email, phone: v._phone }, { ...stripPrivate(v), note: String(data.note ?? "") }, { contactId: v._contactId });
    }

    case "refund.processed": {
      const v = await bookingVars(db, e.bookingId!);
      return guestChannels("guest.refund_update", { email: v._email, phone: v._phone }, { ...stripPrivate(v), refund_amount: inr(Number(data.amountPaise ?? 0)), refund_status: "sent to your original payment; it usually shows within 5–7 working days" }, { contactId: v._contactId });
    }

    case "journey.t7": case "journey.t3": case "journey.t1": case "journey.checkin_day": case "journey.thank_you": {
      const key = { "journey.t7": "guest.t7", "journey.t3": "guest.t3", "journey.t1": "guest.t1", "journey.checkin_day": "guest.checkin_day", "journey.thank_you": "guest.thank_you" }[e.type]!;
      const b = await db.booking.findUniqueOrThrow({ where: { id: e.bookingId! }, select: { status: true } });
      const live = e.type === "journey.thank_you" ? ["CHECKED_OUT", "CLOSED"] : e.type === "journey.checkin_day" ? ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] : ["CONFIRMED", "PRE_ARRIVAL"];
      if (!live.includes(b.status)) return [];
      const v = await bookingVars(db, e.bookingId!);
      if (e.type === "journey.t3" && !v.pending_items) return []; // nothing pending: no reminder
      // The review request opens the one-tap review form: no login, a signed link tied to this booking.
      if (e.type === "journey.thank_you") v.review_link = `${siteUrl()}/review/${(await ensureReviewInvite(db, e.bookingId!)).token}`;
      const at = data.scheduledFor ? new Date(String(data.scheduledFor)) : undefined;
      return guestChannels(key, { email: v._email, phone: v._phone }, stripPrivate(v), { contactId: v._contactId, scheduledFor: at });
    }

    case "marketing.birthday": case "marketing.anniversary": case "marketing.winback": {
      const key = e.type;
      const c = await db.contact.findUniqueOrThrow({ where: { id: e.contactId! }, select: { id: true, firstName: true, email: true, phoneE164: true, isBlocked: true, deletedAt: true } });
      if (c.isBlocked || c.deletedAt) return [];
      const info = prop ? await guestInfoFor(db, prop) : null;
      const vars: Vars = { guest_name: c.firstName, offer_code: info?.rebookPromoCode ?? "", rebook_link: `${siteUrl()}/book`, unsubscribe_link: `${siteUrl()}/unsubscribe?t=${unsubscribeToken(c.id)}` };
      const planned = guestChannels(key, { email: c.email, phone: c.phoneE164 }, vars, { contactId: c.id, scheduledFor: data.scheduledFor ? new Date(String(data.scheduledFor)) : undefined });
      for (const p of planned) {
        if (!info?.marketingEnabled) p.suppressedReason = "marketing is switched off in Guest info settings";
        else if (await optedOut(db, c.id, p.channel)) p.suppressedReason = "guest opted out";
      }
      return planned;
    }

    case "staff.alert": {
      const a = data as { kind: string; title: string; detail: string; roles: Role[]; hasMoney?: boolean; membershipIds?: string[]; path?: string };
      const roles = a.roles.filter((r) => !(a.hasMoney && r === "KITCHEN"));
      const everyone = await staffRecipients(db, e.organizationId, prop!, a.membershipIds?.length ? ["MANAGER", "HOUSEKEEPING", "KITCHEN", "CUSTOM"] as Role[] : roles);
      // a named person (task assignment) gets it alone; otherwise the roles, plus the Owner
      const people = a.membershipIds?.length
        ? everyone.filter((p) => a.membershipIds!.includes(p.membershipId) && !(a.hasMoney && p.role === "KITCHEN"))
        : everyone.filter((p) => roles.includes(p.role) || p.role === "OWNER_ADMIN");
      const code = e.bookingId ? (await db.booking.findUnique({ where: { id: e.bookingId }, select: { code: true } }))?.code ?? "" : "";
      const link = (p: StaffRecipient) => (a.path && p.role !== "OWNER_ADMIN" ? `${siteUrl()}/staff${a.path}` : staffLink(p));
      return staffChannels("staff.alert", people.sort((x, y) => roleOrder.indexOf(x.role) - roleOrder.indexOf(y.role)), (p) => ({ alert_title: a.title, booking_code: code, detail: a.detail, link: link(p) }));
    }
    case "staff.escalation": {
      const row = await db.notification.findUniqueOrThrow({ where: { id: String(data.notificationId) }, select: { id: true, subject: true, preview: true, createdAt: true, bookingId: true, membershipId: true } });
      const member = row.membershipId ? await db.membership.findUnique({ where: { id: row.membershipId }, select: { displayName: true, role: { select: { baseRole: true } } } }) : null;
      const n = { ...row, membership: member };
      const escalateTo: Role[] = n.membership?.role.baseRole === "MANAGER" ? ["OWNER_ADMIN"] : ["MANAGER"];
      const people = (await staffRecipients(db, e.organizationId, prop!, escalateTo)).filter((p) => escalateTo.includes(p.role) || (escalateTo[0] === "MANAGER" && p.role === "OWNER_ADMIN"));
      const code = n.bookingId ? (await db.booking.findUnique({ where: { id: n.bookingId }, select: { code: true } }))?.code ?? "" : "";
      const minutes = Math.round((Date.parse(String(data.at ?? new Date().toISOString())) - n.createdAt.getTime()) / 60_000);
      return staffChannels("staff.escalation", people, (p) => ({ staff_name: n.membership?.displayName ?? "A team member", alert_title: n.subject ?? "an alert", minutes, booking_code: code, changes: n.preview ?? "", link: staffLink(p) }));
    }

    case "staff.digest": {
      const [person] = (await staffRecipients(db, e.organizationId, prop!, ["MANAGER", "HOUSEKEEPING", "KITCHEN"])).filter((p) => p.membershipId === data.membershipId);
      if (!person) return [];
      const date = String(data.date);
      const digest = await digestFor(db, prop!, person.role, date);
      const ROLE: Record<Role, string> = { OWNER_ADMIN: "Owner", MANAGER: "Manager", HOUSEKEEPING: "Caretaker", KITCHEN: "Kitchen" };
      return staffChannels("staff.digest", [person], (p) => ({ staff_name: p.name.split(" ")[0], role_title: ROLE[p.role], date: longDate(date), digest, link: `${siteUrl()}/${p.role === "OWNER_ADMIN" ? "admin" : "staff"}` }), { email: true });
    }
    default:
      return [];
  }
}

/** The 8 am digest for one role: arrivals, departures, meals and money to collect, today and tomorrow. */
export async function digestFor(db: Db, propertyId: string, role: Role, today: string): Promise<string> {
  const tomorrow = addDays(today, 1);
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const sel = { code: true, adults: true, childAges: true, arrivalEta: true, balanceDuePaise: true, contact: { select: { firstName: true, lastName: true } }, bookingUnits: { select: { unit: { select: { name: true } } } } } as const;
  const live = { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] as ("CONFIRMED" | "PRE_ARRIVAL" | "CHECKED_IN")[] };
  const lines: string[] = [];
  const who = (b: { code: string; adults: number; childAges: number[]; contact: { firstName: string; lastName: string | null }; bookingUnits: { unit: { name: string } }[] }) =>
    `${b.contact.firstName} ${b.contact.lastName ?? ""}`.trim() + `, ${b.bookingUnits.map((u) => u.unit.name).join(" + ")}, ${b.adults + b.childAges.length} guests (${b.code})`;
  for (const [label, day] of [["Today", today], ["Tomorrow", tomorrow]] as const) {
    const arrivals = await db.booking.findMany({ where: { propertyId, checkInDate: d(day), status: live }, select: sel, orderBy: { arrivalEta: "asc" } });
    const departures = await db.booking.findMany({ where: { propertyId, checkOutDate: d(day), status: live }, select: sel });
    lines.push(`${label} (${longDate(day)})`);
    lines.push(arrivals.length ? `Arriving: ${arrivals.map((b) => `${who(b)}${b.arrivalEta ? ` ETA ${b.arrivalEta}` : ""}`).join("; ")}` : "Arriving: none");
    lines.push(departures.length ? `Leaving: ${departures.map(who).join("; ")}` : "Leaving: none");
    if (role !== "HOUSEKEEPING") {
      const meals = await db.mealService.findMany({ where: { propertyId, date: d(day), status: { not: "CANCELLED" } }, select: { mealType: true, plannedAdults: true, plannedChildren: true, dietCounts: true, allergyNotes: true } });
      const by = new Map<string, { plates: number; diets: Record<string, number>; allergies: string[] }>();
      for (const m of meals) {
        const g = by.get(m.mealType) ?? { plates: 0, diets: {}, allergies: [] };
        g.plates += m.plannedAdults + m.plannedChildren;
        for (const [k, n] of Object.entries(m.dietCounts as Record<string, number>)) g.diets[k] = (g.diets[k] ?? 0) + n;
        if (m.allergyNotes) g.allergies.push(m.allergyNotes);
        by.set(m.mealType, g);
      }
      const order = ["BREAKFAST", "LUNCH", "SNACKS", "DINNER"];
      lines.push(by.size ? `Meals: ${order.filter((k) => by.has(k)).map((k) => { const g = by.get(k)!; return `${k.toLowerCase()} ${g.plates} (${Object.entries(g.diets).filter(([, n]) => n > 0).map(([x, n]) => `${n} ${x.toLowerCase().replace("_", "-")}`).join(", ")})${g.allergies.length ? ` allergies: ${g.allergies.join("; ")}` : ""}`; }).join("; ")}` : "Meals: none");
    }
    if (role !== "KITCHEN") {
      const owed = arrivals.filter((b) => b.balanceDuePaise > 0);
      lines.push(owed.length ? `Collect: ${owed.map((b) => `${b.code} ${inr(b.balanceDuePaise)}`).join("; ")}` : "Collect: nothing");
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

/** Internal fields (prefixed _) stay out of template variables. */
function stripPrivate<T extends Record<string, unknown>>(v: T): Vars {
  return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith("_"))) as Vars;
}
