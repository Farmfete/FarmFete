import "server-only";
import { systemPrisma } from "@/lib/db/client";

/**
 * Activates the invited memberships of a user who has just proven control of the invite
 * email (verified Supabase session) and set a password. System action: the user has no
 * active membership yet, so no tenant role applies until this completes.
 */
export async function activateInvitedMemberships(userId: string): Promise<number> {
  const db = systemPrisma();
  return db.$transaction(async (tx) => {
    const pending = await tx.membership.findMany({ where: { userId, status: "INVITED" }, select: { id: true, organizationId: true, role: { select: { baseRole: true } } } });
    for (const m of pending) {
      await tx.membership.update({ where: { id: m.id }, data: { status: "ACTIVE", acceptedAt: new Date() } });
      // The first caretaker to join holds the cash at the property (they can't take cash without
      // an account of their own); the Owner can hand it to someone else on the chart of accounts.
      if (m.role.baseRole === "HOUSEKEEPING") {
        await tx.ledgerAccount.updateMany({ where: { organizationId: m.organizationId, systemKey: "cash_property", custodianMembershipId: null }, data: { custodianMembershipId: m.id } });
      }
      await tx.auditLog.create({
        data: {
          organizationId: m.organizationId, actorKind: "staff", actorUserId: userId, actorMembershipId: m.id,
          action: "staff.invite.accept", entityType: "Membership", entityId: m.id,
          before: { status: "INVITED" }, after: { status: "ACTIVE" },
        },
      });
    }
    return pending.length;
  });
}
