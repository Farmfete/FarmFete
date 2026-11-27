import type { PrismaClient } from "@/generated/prisma/client";
import { DB_ROLE, permissionsFor, type BaseRoleKey, type Permission } from "./catalogue";

export type StaffActor = {
  kind: "staff";
  userId: string;
  name: string;
  membershipId: string;
  organizationId: string;
  roleKey: string;
  baseRole: BaseRoleKey;
  dbRole: string;
  permissions: ReadonlySet<Permission>;
  /** "all" for OWNER_ADMIN; otherwise the properties the membership is assigned to. */
  propertyIds: readonly string[] | "all";
};

export type GuestActor = {
  kind: "guest";
  userId: string;
  organizationId: string;
  contactIds: readonly string[];
  dbRole: "ff_guest";
};

export type AnonActor = { kind: "anon"; userId: null; dbRole: "ff_anon" };

export type Actor = StaffActor | GuestActor | AnonActor;

export const ANON: AnonActor = { kind: "anon", userId: null, dbRole: "ff_anon" };

/**
 * Resolves who a Supabase auth user is in FarmFete terms. Runs with the system client
 * because it must read Membership/Role before any role is known; it only ever reads
 * the caller's own rows.
 */
export async function loadActor(
  db: PrismaClient,
  userId: string,
  preferredOrgId?: string | null,
): Promise<Actor> {
  const memberships = await db.membership.findMany({
    where: { userId, status: "ACTIVE", ...(preferredOrgId ? { organizationId: preferredOrgId } : {}) },
    include: { role: true, membershipProperties: { select: { propertyId: true } } },
    orderBy: { createdAt: "asc" },
    take: 1,
  });
  const m = memberships[0];
  if (m) {
    const baseRole = m.role.baseRole as BaseRoleKey;
    return {
      kind: "staff",
      userId,
      name: m.displayName,
      membershipId: m.id,
      organizationId: m.organizationId,
      roleKey: m.role.key,
      baseRole,
      dbRole: DB_ROLE[baseRole],
      permissions: permissionsFor(baseRole, m.role.permissions),
      propertyIds: baseRole === "OWNER_ADMIN" ? "all" : m.membershipProperties.map((p) => p.propertyId),
    };
  }
  const contacts = await db.contact.findMany({
    where: { authUserId: userId, deletedAt: null, ...(preferredOrgId ? { organizationId: preferredOrgId } : {}) },
    select: { id: true, organizationId: true },
  });
  if (contacts.length) {
    const org = contacts[0].organizationId;
    return {
      kind: "guest",
      userId,
      organizationId: org,
      contactIds: contacts.filter((c) => c.organizationId === org).map((c) => c.id),
      dbRole: "ff_guest",
    };
  }
  return ANON;
}
