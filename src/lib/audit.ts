import type { Actor } from "@/lib/access/actor";
import type { Db } from "@/lib/db/scoped";
import { MONEY_COLUMN } from "@/lib/access/catalogue";

export type AuditInput = {
  action: string; // "booking.cancel", "staff.invite", ...
  entityType: string; // Prisma model name
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  propertyId?: string | null;
  organizationId?: string; // required for anonymous/system actors
  requestId?: string;
  effectiveAt?: Date; // for backdated corrections
};

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

/** JSON-safe snapshot: Dates → ISO, BigInt/Decimal → string, undefined dropped. */
export function toAuditJson(value: unknown): JsonValue | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_k, v) => {
      if (typeof v === "bigint") return v.toString();
      if (v && typeof v === "object" && typeof (v as { toFixed?: unknown }).toFixed === "function" && !(typeof v === "number")) {
        return String(v); // Prisma Decimal
      }
      return v;
    }),
  );
}

/** Keys whose values differ between two snapshots (shallow). */
export function changedKeys(before: unknown, after: unknown): string[] {
  const a = (toAuditJson(before) ?? {}) as Record<string, unknown>;
  const b = (toAuditJson(after) ?? {}) as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
}

/** Drop money fields from a snapshot (for actors that may not read amounts). */
export function withoutMoney<T>(snapshot: T): T {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  return Object.fromEntries(Object.entries(snapshot as Record<string, unknown>).filter(([k]) => !MONEY_COLUMN.test(k))) as T;
}

/**
 * Writes one AuditLog row in the caller's transaction, so the audit entry commits or
 * rolls back with the change it describes. Uses createMany (no RETURNING) because most
 * roles may write audit entries but not read them back.
 */
export async function audit(db: Db, actor: Actor, input: AuditInput): Promise<void> {
  const organizationId =
    input.organizationId ?? (actor.kind === "staff" || actor.kind === "guest" ? actor.organizationId : undefined);
  if (!organizationId) throw new Error("audit(): organizationId is required for anonymous actors");
  const mayReadMoney = actor.kind === "staff" && actor.dbRole !== "ff_kitchen";
  const strip = <T,>(v: T) => (mayReadMoney ? v : withoutMoney(v));

  await db.auditLog.createMany({
    data: [
      {
        organizationId,
        propertyId: input.propertyId ?? null,
        actorKind: actor.kind,
        actorUserId: actor.userId,
        actorMembershipId: actor.kind === "staff" ? actor.membershipId : null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        before: toAuditJson(strip(input.before)) ?? undefined,
        after: toAuditJson(strip(input.after)) ?? undefined,
        reason: input.reason,
        requestId: input.requestId,
        effectiveAt: input.effectiveAt,
      },
    ],
  });
}
