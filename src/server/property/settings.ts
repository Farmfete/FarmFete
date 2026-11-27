import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { isBankAccountNumber, isIfsc, isPincode, isUpiId, maskAccount, validateGstin } from "@/lib/format/india";
import { parseMapPin } from "@/lib/format/map";
import { toE164 } from "@/lib/format/phone";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";

const OWNER = { perm: "property.manage" as const };
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm, e.g. 12:30");
const opt = <T extends z.ZodType>(s: T) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), s.optional());

async function propertyAndEntity(db: Db) {
  const id = await currentPropertyId(db);
  return db.property.findUniqueOrThrow({ where: { id }, include: { legalEntity: true } });
}

export const propertySettings = defineOp(OWNER, async ({ db }) => {
  const p = await propertyAndEntity(db);
  const policies = await db.policy.findMany({
    where: { propertyId: p.id, kind: { in: ["HOUSE_RULES", "CANCELLATION"] } },
    orderBy: [{ kind: "asc" }, { version: "desc" }],
  });
  const latest = (kind: string) => policies.find((x) => x.kind === kind) ?? null;
  const approved = (kind: string) => policies.find((x) => x.kind === kind && x.status === "APPROVED" && !x.effectiveTo) ?? null;
  return {
    property: p,
    entity: p.legalEntity,
    houseRules: { current: approved("HOUSE_RULES"), latest: latest("HOUSE_RULES") },
    cancellation: { current: approved("CANCELLATION"), latest: latest("CANCELLATION") },
  };
});

// ── property details ───────────────────────────────────────────────────

export const PropertyDetails = z.object({
  name: z.string().trim().min(2).max(120),
  addressLine1: z.string().trim().min(3).max(200),
  addressLine2: opt(z.string().trim().max(200)),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().trim().refine(isPincode, "Pincode is 6 digits"),
  phone: z.string().trim().transform((v, ctx) => toE164(v) ?? (ctx.addIssue({ code: "custom", message: "Enter a valid phone number" }), z.NEVER)),
  email: z.string().trim().toLowerCase().email(),
});

export const updatePropertyDetails = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof PropertyDetails>) => {
  const input = PropertyDetails.parse(raw);
  const p = await propertyAndEntity(db);
  const before = { name: p.name, addressLine1: p.addressLine1, addressLine2: p.addressLine2, city: p.city, state: p.state, pincode: p.pincode, phone: p.phone, email: p.email };
  await db.property.update({ where: { id: p.id }, data: { ...input, addressLine2: input.addressLine2 ?? null }, select: { id: true } });
  await audit(db, actor, { action: "property.details", entityType: "Property", entityId: p.id, propertyId: p.id, before, after: input });
});

export const LocationInput = z.object({ pin: z.string().trim().min(3).max(2000) });

/** Accepts a pasted Google Maps / OSM link or "lat, lng". */
export const updateLocation = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof LocationInput>) => {
  const { pin } = LocationInput.parse(raw);
  const ll = parseMapPin(pin);
  if (!ll) throw new InvalidRequest("Couldn't find a location in that. Paste the full Google Maps link (not a maps.app.goo.gl short link) or \"lat, lng\".");
  const p = await propertyAndEntity(db);
  const mapUrl = /^https:\/\//.test(pin) ? pin : null;
  await db.property.update({ where: { id: p.id }, data: { latitude: ll.lat, longitude: ll.lng, mapUrl }, select: { id: true } });
  await audit(db, actor, {
    action: "property.location", entityType: "Property", entityId: p.id, propertyId: p.id,
    before: { latitude: p.latitude?.toString() ?? null, longitude: p.longitude?.toString() ?? null }, after: { latitude: ll.lat, longitude: ll.lng },
  });
  return ll;
});

export const TimesInput = z
  .object({
    checkInTime: time,
    checkOutTime: time,
    turnoverBufferMinutes: z.coerce.number().int().min(0).max(720),
  })
  .refine((v) => v.checkInTime > v.checkOutTime, { message: "Check-in time must be later in the day than check-out time", path: ["checkInTime"] });

/** Applies to new holds and bookings; existing stays keep the times they were booked with. */
export const updateTimes = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof TimesInput>) => {
  const input = TimesInput.parse(raw);
  const p = await propertyAndEntity(db);
  await db.property.update({ where: { id: p.id }, data: input, select: { id: true } });
  await audit(db, actor, {
    action: "property.times", entityType: "Property", entityId: p.id, propertyId: p.id,
    before: { checkInTime: p.checkInTime, checkOutTime: p.checkOutTime, turnoverBufferMinutes: p.turnoverBufferMinutes }, after: input,
  });
});

// ── online payments (checkout advance, balance collection, pre-arrival) ─

export const PaymentSettingsInput = z.object({
  advancePercent: z.coerce.number().int().min(0, "0 means full payment only").max(100),
  checkoutHoldMinutes: z.coerce.number().int().min(5).max(60),
  balanceLinkDaysBefore: z.coerce.number().int().min(0).max(60),
  balanceReminderDays: z.string().trim().regex(/^(\d{1,2}(\s*,\s*\d{1,2})*)?$/, "Days as numbers, e.g. 3, 1"),
  preArrivalOpensDays: z.coerce.number().int().min(0).max(60),
});

/** How online checkout takes money and when the balance and pre-arrival messages go. New bookings only. */
export const updatePaymentSettings = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof PaymentSettingsInput>) => {
  const v = PaymentSettingsInput.parse(raw);
  const p = await propertyAndEntity(db);
  const reminders = [...new Set(v.balanceReminderDays.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n)))].sort((a, b) => b - a);
  if (reminders.some((d) => d >= v.balanceLinkDaysBefore)) throw new InvalidRequest("Reminders must come after the link (fewer days before check-in)");
  const data = { advancePercentBp: v.advancePercent * 100, checkoutHoldMinutes: v.checkoutHoldMinutes, balanceLinkDaysBefore: v.balanceLinkDaysBefore, balanceReminderDays: reminders, preArrivalOpensDays: v.preArrivalOpensDays };
  await db.property.update({ where: { id: p.id }, data, select: { id: true } });
  await audit(db, actor, {
    action: "property.payments", entityType: "Property", entityId: p.id, propertyId: p.id,
    before: { advancePercentBp: p.advancePercentBp, checkoutHoldMinutes: p.checkoutHoldMinutes, balanceLinkDaysBefore: p.balanceLinkDaysBefore, balanceReminderDays: p.balanceReminderDays, preArrivalOpensDays: p.preArrivalOpensDays }, after: data,
  });
});

// ── GST & bank (invoice identity, per legal entity) ─────────────────────

export const GstInput = z
  .object({
    legalName: z.string().trim().min(2).max(160),
    gstStatus: z.enum(["unregistered", "applied", "registered"]),
    gstin: opt(z.string().trim().toUpperCase()),
    stateCode: z.string().trim().regex(/^\d{2}$/, "State code is 2 digits (Maharashtra = 27)"),
    address: z.string().trim().min(5).max(400),
  })
  .superRefine((v, ctx) => {
    if (v.gstStatus === "registered" && !v.gstin) ctx.addIssue({ code: "custom", path: ["gstin"], message: "Enter the GSTIN" });
    if (v.gstin) {
      const r = validateGstin(v.gstin);
      if (!r.ok) ctx.addIssue({ code: "custom", path: ["gstin"], message: r.reason });
      else if (r.stateCode !== v.stateCode) ctx.addIssue({ code: "custom", path: ["stateCode"], message: `The GSTIN is registered in state ${r.stateCode}` });
    }
  });

export const updateGst = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof GstInput>) => {
  const input = GstInput.parse(raw);
  const { legalEntity: e } = await propertyAndEntity(db);
  const data = { name: input.legalName, gstStatus: input.gstStatus, gstin: input.gstin ?? null, stateCode: input.stateCode, address: input.address };
  await db.legalEntity.update({ where: { id: e.id }, data, select: { id: true } });
  await audit(db, actor, {
    action: "entity.gst", entityType: "LegalEntity", entityId: e.id,
    before: { name: e.name, gstStatus: e.gstStatus, gstin: e.gstin, stateCode: e.stateCode, address: e.address }, after: data,
  });
});

export const BankInput = z
  .object({
    bankAccountName: opt(z.string().trim().max(120)),
    bankName: opt(z.string().trim().max(120)),
    bankAccountNumber: opt(z.string().trim().transform((v) => v.replace(/\s/g, "")).pipe(z.string().refine(isBankAccountNumber, "Account numbers are 9–18 digits"))),
    bankIfsc: opt(z.string().trim().toUpperCase().pipe(z.string().refine(isIfsc, "IFSC looks like HDFC0001234"))),
    upiId: opt(z.string().trim().pipe(z.string().refine(isUpiId, "UPI IDs look like farmfete@okhdfcbank"))),
    /** The form never receives the stored number; leaving it blank keeps it. */
    keepExistingAccount: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if ((v.bankAccountNumber || v.keepExistingAccount) && !v.bankIfsc) ctx.addIssue({ code: "custom", path: ["bankIfsc"], message: "Add the IFSC for this account" });
    if ((v.bankAccountNumber || v.keepExistingAccount) && !v.bankAccountName) ctx.addIssue({ code: "custom", path: ["bankAccountName"], message: "Add the account holder's name" });
  });

export const updateBank = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof BankInput>) => {
  const input = BankInput.parse(raw);
  const { legalEntity: e } = await propertyAndEntity(db);
  const data = {
    bankAccountName: input.bankAccountName ?? null, bankName: input.bankName ?? null,
    bankAccountNumber: input.bankAccountNumber ?? (input.keepExistingAccount ? e.bankAccountNumber : null), bankIfsc: input.bankIfsc ?? null, upiId: input.upiId ?? null,
  };
  await db.legalEntity.update({ where: { id: e.id }, data, select: { id: true } });
  const masked = (d: typeof data | typeof e) => ({ ...d, bankAccountNumber: d.bankAccountNumber ? maskAccount(d.bankAccountNumber) : null });
  await audit(db, actor, {
    action: "entity.bank", entityType: "LegalEntity", entityId: e.id,
    before: masked({ bankAccountName: e.bankAccountName, bankName: e.bankName, bankAccountNumber: e.bankAccountNumber, bankIfsc: e.bankIfsc, upiId: e.upiId } as typeof data),
    after: masked(data),
  });
});

// ── house rules & cancellation policy (versioned) ──────────────────────

async function nextVersion(db: Db, propertyId: string, kind: "HOUSE_RULES" | "CANCELLATION") {
  const last = await db.policy.findFirst({ where: { propertyId, kind }, orderBy: { version: "desc" }, select: { version: true } });
  return (last?.version ?? 0) + 1;
}

async function publish(db: Db, propertyId: string, kind: "HOUSE_RULES" | "CANCELLATION", policyId: string, membershipId: string) {
  const now = new Date();
  await db.policy.updateMany({ where: { propertyId, kind, status: "APPROVED", effectiveTo: null, NOT: { id: policyId } }, data: { effectiveTo: now, status: "RETIRED" } });
  await db.policy.update({ where: { id: policyId }, data: { status: "APPROVED", effectiveFrom: now, approvedByMembershipId: membershipId }, select: { id: true } });
}

export const HouseRulesInput = z.object({ body: z.string().trim().min(10, "Write at least a line of house rules").max(10_000) });

/** House rules are the owner's to set (B12): saving publishes a new version immediately. */
export const saveHouseRules = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof HouseRulesInput>) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const { body } = HouseRulesInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const version = await nextVersion(db, propertyId, "HOUSE_RULES");
  const p = await db.policy.create({
    data: { organizationId: actor.organizationId, propertyId, kind: "HOUSE_RULES", version, status: "DRAFT", title: "House rules", body, effectiveFrom: new Date() },
    select: { id: true },
  });
  await publish(db, propertyId, "HOUSE_RULES", p.id, actor.membershipId);
  await audit(db, actor, { action: "policy.house_rules.publish", entityType: "Policy", entityId: p.id, propertyId, after: { version, body } });
  return { version };
});

export const CancellationInput = z.object({
  body: z.string().trim().min(10).max(10_000),
  tiers: z
    .array(z.object({ daysBefore: z.coerce.number().int().min(0).max(365), refundPercent: z.coerce.number().int().min(0).max(100) }))
    .min(1, "Add at least one tier")
    .max(10)
    .refine((t) => new Set(t.map((x) => x.daysBefore)).size === t.length, "Each tier needs a different number of days")
    .transform((t) => [...t].sort((a, b) => b.daysBefore - a.daysBefore))
    .refine((t) => t.every((x, i) => i === 0 || x.refundPercent <= t[i - 1].refundPercent), "Refunds can't increase closer to arrival"),
  nonRefundableDiscountPercent: z.coerce.number().int().min(0).max(50).optional(),
});

/**
 * Cancellation policy is saved as a draft (status PROPOSED) and only reaches guests when the
 * owner approves it. Refund automation stays switched off under DEC-04 regardless.
 */
export const saveCancellationDraft = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof CancellationInput>) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const input = CancellationInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const draft = await db.policy.findFirst({ where: { propertyId, kind: "CANCELLATION", status: { in: ["DRAFT", "PROPOSED"] } }, orderBy: { version: "desc" } });
  const rules = { tiers: input.tiers, nonRefundableDiscountPercent: input.nonRefundableDiscountPercent ?? null };
  const p = draft
    ? await db.policy.update({ where: { id: draft.id }, data: { body: input.body, rules, status: "PROPOSED" }, select: { id: true, version: true } })
    : await db.policy.create({
        data: {
          organizationId: actor.organizationId, propertyId, kind: "CANCELLATION", version: await nextVersion(db, propertyId, "CANCELLATION"),
          status: "PROPOSED", title: "Cancellation policy", body: input.body, rules, decisionCode: "DEC-04", effectiveFrom: new Date(),
        },
        select: { id: true, version: true },
      });
  await audit(db, actor, { action: "policy.cancellation.draft", entityType: "Policy", entityId: p.id, propertyId, before: draft ? { body: draft.body, rules: draft.rules } : undefined, after: { body: input.body, rules } });
  return p;
});

export const approveCancellationPolicy = defineOp(OWNER, async ({ db, actor }, policyId: string) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const propertyId = await currentPropertyId(db);
  const draft = await db.policy.findFirst({ where: { id: policyId, propertyId, kind: "CANCELLATION", status: { in: ["DRAFT", "PROPOSED"] } } });
  if (!draft) throw new InvalidRequest("Nothing to approve");
  await publish(db, propertyId, "CANCELLATION", draft.id, actor.membershipId);
  await audit(db, actor, { action: "policy.cancellation.approve", entityType: "Policy", entityId: draft.id, propertyId, after: { version: draft.version, status: "APPROVED" } });
});
