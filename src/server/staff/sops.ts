import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { audit } from "@/lib/audit";
import { DEFAULT_SOPS, type CallWho } from "@/lib/sop/defaults";
import { isSopAction } from "@/lib/sop/actions";
import { InvalidRequest } from "@/server/availability/engine";

/**
 * "What to do if…" SOPs. Staff read the ones meant for their role; the Owner edits them.
 * The first time a property's library is opened, the starting set is created (system write).
 */

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};

async function propertyId(db: Db) {
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!p) throw new NotFound("No property");
  return p.id;
}

async function ensureDefaults(organizationId: string, pid: string) {
  const sys = systemPrisma();
  if (await sys.sop.count({ where: { propertyId: pid } })) return;
  await sys.sop.createMany({
    data: DEFAULT_SOPS.map((s, i) => ({
      organizationId, propertyId: pid, key: s.key, titleEn: s.titleEn, titleHi: s.titleHi, stepsEn: s.stepsEn.join("\n"), stepsHi: s.stepsHi.join("\n"),
      callWho: s.callWho, actions: s.actions, roles: s.roles, sortOrder: i * 10,
    })),
    skipDuplicates: true,
  });
}

/** Phones for "who to call": the manager and owner from the staff list; the guest from the booking. */
async function resolvePhones(a: StaffActor, pid: string, bookingCode?: string | null) {
  const sys = systemPrisma();
  const people = await sys.membership.findMany({
    where: { organizationId: a.organizationId, status: "ACTIVE", role: { baseRole: { in: ["MANAGER", "OWNER_ADMIN"] } }, OR: [{ role: { baseRole: "OWNER_ADMIN" } }, { membershipProperties: { some: { propertyId: pid } } }] },
    select: { displayName: true, phone: true, role: { select: { baseRole: true } }, user: { select: { phone: true } } },
    orderBy: { createdAt: "asc" },
  });
  const pick = (role: string) => people.find((m) => m.role.baseRole === role && (m.phone || m.user.phone));
  let guest: { name: string; phone: string | null } | null = null;
  if (bookingCode && (a.permissions.has("crm.arrivals") || a.permissions.has("crm.read"))) {
    const b = await sys.booking.findFirst({ where: { organizationId: a.organizationId, code: bookingCode.toUpperCase(), status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] } }, select: { contact: { select: { firstName: true, phoneE164: true } } } });
    if (b) guest = { name: b.contact.firstName, phone: b.contact.phoneE164 };
  }
  return (c: CallWho) => {
    if (c.phone) return { label: c.label, labelHi: c.labelHi ?? c.label, phone: c.phone, name: null as string | null };
    if (c.role === "GUEST") return guest ? { label: c.label, labelHi: c.labelHi ?? c.label, phone: guest.phone, name: guest.name } : null;
    const m = c.role ? pick(c.role) : undefined;
    return m ? { label: c.label, labelHi: c.labelHi ?? c.label, phone: m.phone ?? m.user.phone, name: m.displayName } : { label: c.label, labelHi: c.labelHi ?? c.label, phone: null, name: null };
  };
}

const forRole = (a: StaffActor) => (roles: string[]) => a.baseRole === "OWNER_ADMIN" || !roles.length || roles.includes(a.baseRole);

/** The SOP list (optionally only the given keys, for a screen's "What to do if…" panel). */
export const sopLibrary = defineOp({ perm: "people.self" }, async ({ db, actor }, keys?: readonly string[]) => {
  const a = staff(actor);
  const pid = await propertyId(db);
  await ensureDefaults(a.organizationId, pid);
  const rows = await db.sop.findMany({
    where: { propertyId: pid, isActive: true, ...(keys ? { key: { in: [...keys] } } : {}) },
    select: { key: true, titleEn: true, titleHi: true, roles: true, sortOrder: true },
    orderBy: { sortOrder: "asc" },
  });
  const ok = forRole(a);
  return rows.filter((r) => ok(r.roles)).map(({ key, titleEn, titleHi }) => ({ key, titleEn, titleHi }));
});

/** One SOP with its steps, people to call (phones resolved) and the app actions it offers. */
export const sopDetail = defineOp({ perm: "people.self" }, async ({ db, actor }, key: string, bookingCode?: string | null) => {
  const a = staff(actor);
  const pid = await propertyId(db);
  await ensureDefaults(a.organizationId, pid);
  const s = await db.sop.findFirst({ where: { propertyId: pid, key, isActive: true }, select: { key: true, titleEn: true, titleHi: true, stepsEn: true, stepsHi: true, callWho: true, actions: true, roles: true, updatedAt: true } });
  if (!s || !forRole(a)(s.roles)) throw new NotFound("Not found");
  const resolve = await resolvePhones(a, pid, bookingCode);
  return {
    key: s.key, titleEn: s.titleEn, titleHi: s.titleHi, updatedAt: s.updatedAt,
    stepsEn: s.stepsEn.split("\n").map((x) => x.trim()).filter(Boolean), stepsHi: s.stepsHi.split("\n").map((x) => x.trim()).filter(Boolean),
    call: ((s.callWho ?? []) as CallWho[]).map(resolve).filter((x): x is NonNullable<typeof x> => !!x),
    actions: s.actions.filter(isSopAction),
  };
});

// ── Owner: edit ─────────────────────────────────────────────────────────────

export const sopAdminList = defineOp({ perm: "property.manage" }, async ({ db, actor }) => {
  const a = staff(actor);
  const pid = await propertyId(db);
  await ensureDefaults(a.organizationId, pid);
  return db.sop.findMany({ where: { propertyId: pid }, select: { id: true, key: true, titleEn: true, titleHi: true, roles: true, isActive: true, actions: true, updatedAt: true, sortOrder: true }, orderBy: { sortOrder: "asc" } });
});

export const sopForEdit = defineOp({ perm: "property.manage" }, async ({ db }, id: string) => {
  const s = await db.sop.findUnique({ where: { id }, select: { id: true, key: true, titleEn: true, titleHi: true, stepsEn: true, stepsHi: true, callWho: true, actions: true, roles: true, isActive: true, sortOrder: true } });
  if (!s) throw new NotFound("SOP not found");
  return { ...s, callWho: (s.callWho ?? []) as CallWho[] };
});

const Call = z.object({ label: z.string().trim().min(1).max(40), labelHi: z.string().trim().max(40).optional(), role: z.enum(["MANAGER", "OWNER_ADMIN", "GUEST"]).optional(), phone: z.string().trim().max(20).optional() });
export const SopInput = z.object({
  id: z.string().uuid().optional(),
  key: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, "Short id: letters, numbers and dashes"),
  titleEn: z.string().trim().min(3).max(100),
  titleHi: z.string().trim().min(2).max(100),
  stepsEn: z.string().trim().min(3).max(4000),
  stepsHi: z.string().trim().min(2).max(4000),
  callWho: z.array(Call).max(8).default([]),
  actions: z.array(z.string()).max(8).default([]).refine((xs) => xs.every(isSopAction), "Unknown action"),
  roles: z.array(z.enum(["HOUSEKEEPING", "KITCHEN", "MANAGER"])).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(500),
});

export const saveSop = defineOp({ perm: "property.manage" }, async ({ db, actor }, raw: z.input<typeof SopInput>) => {
  const a = staff(actor);
  const v = SopInput.parse(raw);
  const pid = await propertyId(db);
  const clash = await db.sop.findFirst({ where: { propertyId: pid, key: v.key, ...(v.id ? { id: { not: v.id } } : {}) }, select: { id: true } });
  if (clash) throw new InvalidRequest("Another SOP already uses that id");
  const data = { key: v.key, titleEn: v.titleEn, titleHi: v.titleHi, stepsEn: v.stepsEn, stepsHi: v.stepsHi, callWho: v.callWho, actions: v.actions, roles: v.roles, isActive: v.isActive, sortOrder: v.sortOrder, updatedByMembershipId: a.membershipId };
  const row = v.id
    ? await db.sop.update({ where: { id: v.id }, data, select: { id: true } })
    : await db.sop.create({ data: { organizationId: a.organizationId, propertyId: pid, ...data }, select: { id: true } });
  await audit(db, actor, { action: v.id ? "sop.updated" : "sop.created", entityType: "Sop", entityId: row.id, propertyId: pid, after: { key: v.key, titleEn: v.titleEn } });
  return row;
});
