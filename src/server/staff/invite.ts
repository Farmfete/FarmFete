import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { supabaseProvisioner, type AuthProvisioner } from "@/server/auth/provisioner";

export const InviteStaffInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().min(2).max(80),
  roleKey: z.enum(["owner", "manager", "caretaker", "kitchen"]),
  propertyIds: z.array(z.string().uuid()).default([]),
});
export type InviteStaffInput = z.input<typeof InviteStaffInput>;

/**
 * Invite-only staff onboarding (A2). Only roles holding `staff.invite` (Owner by default)
 * may invite; the role is fixed at invite time. Supabase emails a link; the invitee sets
 * their own password and the membership becomes ACTIVE on acceptance.
 */
export const inviteStaff = defineOp(
  { perm: "staff.invite" },
  async ({ db, actor }, raw: InviteStaffInput, provisioner: AuthProvisioner = supabaseProvisioner()) => {
    if (actor.kind !== "staff") throw new AccessDenied();
    const input = InviteStaffInput.parse(raw);
    const role = await db.role.findFirst({ where: { key: input.roleKey }, select: { id: true, key: true, baseRole: true } });
    if (!role) throw new Error(`role ${input.roleKey} does not exist in this organisation`);

    const existing = await db.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) {
      const member = await db.membership.findFirst({ where: { userId: existing.id }, select: { id: true } });
      if (member) throw new Error(`${input.email} is already a member`);
    }
    const userId =
      existing?.id ??
      (await provisioner.inviteStaffUser({
        email: input.email,
        name: input.name,
        redirectTo: `${env.siteUrl()}/auth/confirm?next=/invite/set-password`,
      }));
    // createMany: no RETURNING. The invitee isn't in this organisation yet, so RLS (correctly)
    // won't let the inviter read their User row back until the membership exists.
    if (!existing) await db.user.createMany({ data: [{ id: userId, email: input.email, name: input.name }] });

    const membership = await db.membership.create({
      data: {
        organizationId: actor.organizationId, userId, roleId: role.id, displayName: input.name,
        status: "INVITED", invitedAt: new Date(), invitedByMembershipId: actor.membershipId,
        activeFrom: new Date(new Date().toISOString().slice(0, 10)),
      },
      select: { id: true, status: true, roleId: true },
    });
    const propertyIds = role.baseRole === "OWNER_ADMIN" ? [] : input.propertyIds;
    if (propertyIds.length) {
      await db.membershipProperty.createMany({
        data: propertyIds.map((propertyId) => ({ organizationId: actor.organizationId, propertyId, membershipId: membership.id })),
      });
    }
    await audit(db, actor, {
      action: "staff.invite", entityType: "Membership", entityId: membership.id,
      after: { email: input.email, name: input.name, role: role.key, propertyIds, status: membership.status },
    });
    return { membershipId: membership.id, userId };
  },
);

export const staffList = defineOp({ perm: "staff.read" }, async ({ db }) =>
  db.membership.findMany({
    select: {
      id: true, displayName: true, status: true, invitedAt: true, acceptedAt: true,
      role: { select: { key: true, name: true } }, user: { select: { email: true } },
    },
    orderBy: { createdAt: "asc" },
  }),
);
