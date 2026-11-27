import { describe, expect, it } from "vitest";
import { runAs } from "@/lib/db/scoped";
import { guardAs } from "@/lib/access/guard";
import { AccessDenied } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { offlineProvisioner } from "@/server/auth/provisioner";
import { activateInvitedMemberships } from "@/server/auth/accept-invite";
import { ensureGuestLogin } from "@/server/guests/ensure-guest-login";
import { inviteStaff } from "@/server/staff/invite";
import { loadActor } from "@/lib/access/actor";
import { db, seed, staffActor } from "../support/actors";

describe("tenant isolation (TEST-01)", () => {
  it("an owner of one organisation can't see another organisation's data", async () => {
    const other = await db().organization.create({ data: { name: "Other Farm", slug: `other-${Date.now()}` } });
    await db().contact.create({ data: { organizationId: other.id, firstName: "Hidden", phoneE164: "+919999988888" } });
    const owner = await staffActor("owner");
    const seen = await runAs({ userId: owner.userId, dbRole: owner.dbRole }, (d) =>
      d.contact.findMany({ where: { organizationId: other.id }, select: { id: true } }),
    );
    expect(seen).toEqual([]);
    const orgs = await runAs({ userId: owner.userId, dbRole: owner.dbRole }, (d) => d.organization.findMany({ select: { id: true } }));
    expect(orgs.map((o) => o.id)).toEqual([seed().organizationId]);
  });
});

describe("audit log helper", () => {
  it("records actor, action, entity and before/after in the same transaction", async () => {
    const manager = await staffActor("manager");
    const unit = await db().unit.findFirstOrThrow({ where: { code: "NEST" } });
    await guardAs(manager, { perm: "inventory.manage" }, async ({ db: d, actor }) => {
      const before = await d.unit.findUniqueOrThrow({ where: { id: unit.id }, select: { name: true, readiness: true } });
      const after = await d.unit.update({ where: { id: unit.id }, data: { readiness: "DIRTY" }, select: { name: true, readiness: true } });
      await audit(d, actor, { action: "unit.readiness", entityType: "Unit", entityId: unit.id, before, after, propertyId: unit.propertyId });
    });
    const row = await db().auditLog.findFirstOrThrow({ where: { action: "unit.readiness", entityId: unit.id }, orderBy: { createdAt: "desc" } });
    expect(row.actorMembershipId).toBe(manager.membershipId);
    expect(row.actorUserId).toBe(manager.userId);
    expect(row.before).toEqual({ name: "The Nest", readiness: "READY" });
    expect(row.after).toEqual({ name: "The Nest", readiness: "DIRTY" });
  });

  it("rolls back with the change it describes", async () => {
    const manager = await staffActor("manager");
    const unit = await db().unit.findFirstOrThrow({ where: { code: "VANITY" } });
    await expect(
      guardAs(manager, { perm: "inventory.manage" }, async ({ db: d, actor }) => {
        await audit(d, actor, { action: "unit.rollback-test", entityType: "Unit", entityId: unit.id, after: { x: 1 } });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db().auditLog.count({ where: { action: "unit.rollback-test" } })).toBe(0);
  });

  it("kitchen can write audit entries but cannot read the log, and money is stripped", async () => {
    const kitchen = await staffActor("kitchen");
    await guardAs(kitchen, { perm: "kitchen.work" }, ({ db: d, actor }) =>
      audit(d, actor, { action: "kitchen.test", entityType: "KitchenOrder", entityId: "00000000-0000-0000-0000-000000000000", after: { status: "SERVED", totalPaise: 50000 } }),
    );
    const row = await db().auditLog.findFirstOrThrow({ where: { action: "kitchen.test" } });
    expect(row.after).toEqual({ status: "SERVED" });
    await expect(runAs({ userId: kitchen.userId, dbRole: kitchen.dbRole }, (d) => d.auditLog.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
  });

  it("audit log rows are append-only", async () => {
    const row = await db().auditLog.findFirstOrThrow();
    await expect(db().auditLog.update({ where: { id: row.id }, data: { reason: "x" } })).rejects.toThrow(/append-only/);
  });
});

describe("staff invite (invite-only, role fixed at invite)", () => {
  it("owner invites; membership is INVITED until the invitee sets a password", async () => {
    const owner = await staffActor("owner");
    const email = `new.caretaker.${Date.now()}@farmfete.test`;
    const { userId, membershipId } = await inviteStaff.as(owner, { email, name: "New Caretaker", roleKey: "caretaker", propertyIds: [seed().propertyId] }, offlineProvisioner());
    const m = await db().membership.findUniqueOrThrow({ where: { id: membershipId }, include: { role: true, membershipProperties: true } });
    expect(m.status).toBe("INVITED");
    expect(m.role.key).toBe("caretaker");
    expect(m.membershipProperties.map((p) => p.propertyId)).toEqual([seed().propertyId]);
    expect((await loadActor(db(), userId)).kind).toBe("anon"); // no access until accepted
    expect(await db().auditLog.count({ where: { action: "staff.invite", entityId: membershipId } })).toBe(1);

    await activateInvitedMemberships(userId);
    const actor = await loadActor(db(), userId);
    expect(actor.kind).toBe("staff");
    expect(actor.kind === "staff" && actor.baseRole).toBe("HOUSEKEEPING");
  });

  it("only the owner can invite", async () => {
    for (const role of ["manager", "caretaker", "kitchen"] as const) {
      const a = await staffActor(role);
      await expect(inviteStaff.as(a, { email: `x.${role}@farmfete.test`, name: "X Y", roleKey: "manager" }, offlineProvisioner())).rejects.toBeInstanceOf(AccessDenied);
    }
  });
});

describe("guest login is auto-created on first booking", () => {
  it("creates once, links the contact, and is idempotent", async () => {
    const s = seed();
    const c = await db().contact.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, firstName: "First", lastName: "Timer", phoneE164: "+919812300011" } });
    const first = await ensureGuestLogin(db(), offlineProvisioner(), c.id);
    const again = await ensureGuestLogin(db(), offlineProvisioner(), c.id);
    expect(first.created).toBe(true);
    expect(again).toEqual({ authUserId: first.authUserId, created: false });
    const actor = await loadActor(db(), first.authUserId);
    expect(actor.kind).toBe("guest");
  });

  it("every guest with a confirmed booking can sign in", async () => {
    // Holds don't create sign-ins (an expired hold shouldn't leave an account behind);
    // confirmation does, via ensureGuestLogin.
    const missing = await db().contact.count({
      // erased guests (DPDP) lose their sign-in on purpose; stays imported as history predate the app
      where: { deletedAt: null, bookings: { some: { status: { notIn: ["HELD", "AWAITING_PAYMENT", "HOLD_EXPIRED", "CANCELLED"] }, importedHistory: false } }, authUserId: null },
    });
    expect(missing).toBe(0);
  });
});
