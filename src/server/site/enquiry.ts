// access: public-system — website enquiry form. Visitors aren't signed in, so this runs as the
// system after strict validation, writes one Enquiry (channel WEBSITE, with attribution) and
// returns nothing but a reference.
import "server-only";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { z } from "zod";
import { systemPrisma } from "@/lib/db/client";
import { emit } from "@/server/notify/bus";
import { assertDate, nightsBetween } from "@/lib/format/dates";
import { toE164 } from "@/lib/format/phone";
import type { Attribution } from "@/lib/attribution";
import { InvalidRequest } from "@/server/availability/engine";

const date = z.preprocess((v) => (v === "" ? undefined : v), z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Use a valid date").optional());

export const EnquiryInput = z
  .object({
    kind: z.enum(["stay", "event", "general"]).default("general"),
    name: z.string().trim().min(2, "Tell us your name").max(120),
    phone: z.string().trim().min(8, "Add a phone number we can reach you on").max(30),
    email: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().email("That email doesn't look right").max(160).optional()),
    checkIn: date,
    checkOut: date,
    adults: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().min(1).max(500).optional()),
    children: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().min(0).max(200).optional()),
    eventType: z.string().trim().max(80).optional(),
    interest: z.string().trim().max(120).optional(),
    message: z.string().trim().max(2000).optional(),
    page: z.string().trim().max(200).optional(),
    /** DPDP notice accepted (the checkbox beside the form). */
    consent: z.union([z.literal("on"), z.literal(true)], { error: "Please agree to the privacy notice so we can reply" }),
    /** Honeypot: people never see this field. */
    website: z.string().max(0, "Something went wrong; please try again").optional(),
  })
  .refine((v) => !v.checkIn || !v.checkOut || v.checkOut > v.checkIn, { path: ["checkOut"], message: "Check-out must be after check-in" })
  .refine((v) => !v.checkIn || !v.checkOut || nightsBetween(v.checkIn, v.checkOut) <= 60, { path: ["checkOut"], message: "Pick up to 60 nights" });

// Best-effort per-IP limit (per server instance): 5 enquiries per 10 minutes.
const hits = new Map<string, number[]>();
export function rateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5_000) hits.clear();
  return recent.length > 5;
}

export async function submitEnquiry(raw: unknown, attribution: Attribution | null) {
  const v = EnquiryInput.parse(raw);
  const phone = toE164(v.phone);
  if (!phone) throw new InvalidRequest("That phone number doesn't look right");
  const db = systemPrisma();
  const property = await db.property.findFirst({
    where: { slug: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete", isActive: true },
    select: { id: true, organizationId: true },
  });
  if (!property) throw new InvalidRequest("Unknown property");
  const contact = await db.contact.findFirst({ where: { organizationId: property.organizationId, phoneE164: phone }, select: { id: true } });
  const message = [
    v.kind === "event" ? `Event${v.eventType ? `: ${v.eventType}` : ""}` : v.kind === "stay" ? "Stay enquiry" : null,
    v.children ? `${v.children} children` : null,
    v.message,
  ].filter(Boolean).join("\n");
  const e = await db.$transaction(async (tx) => {
    const row = await tx.enquiry.create({
      data: {
        organizationId: property.organizationId, propertyId: property.id, contactId: contact?.id ?? null, channel: "WEBSITE", sourceDetail: "website_form",
        queryType: v.kind === "event" ? "EVENT" : v.kind === "stay" ? "STAY" : null, flexibleDates: !v.checkIn,
        name: v.name, phoneE164: phone, email: v.email ?? null, productInterest: v.interest ?? (v.kind === "event" ? "Entire Farm (event)" : null),
        adults: v.adults ?? null, childAges: [], message: message || null, eventType: v.kind === "event" ? (v.eventType ?? "Event") : null,
        checkIn: v.checkIn ? new Date(`${v.checkIn}T00:00:00Z`) : null, checkOut: v.checkOut ? new Date(`${v.checkOut}T00:00:00Z`) : null,
        utm: JSON.parse(JSON.stringify({ ...(attribution ?? { firstTouch: null, lastTouch: null }), page: v.page ?? null, consent: { purpose: "DATA_PROCESSING", noticeVersion: PRIVACY_NOTICE_VERSION, at: new Date().toISOString(), source: "enquiry_form" } })),
      },
      select: { id: true },
    });
    // Guest gets "thanks + brochure + availability for their dates"; the manager sees it in the Query Directory.
    await emit(tx, { type: "enquiry.received", organizationId: property.organizationId, propertyId: property.id, enquiryId: row.id, contactId: contact?.id ?? null, dedupeKey: `enquiry.received:${row.id}` });
    return row;
  });
  return { reference: e.id.slice(0, 8).toUpperCase() };
}
