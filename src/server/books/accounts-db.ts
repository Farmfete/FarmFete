import type { Db } from "@/lib/db/scoped";
import { CHART } from "@/lib/books/chart";

export type AccountKey = (typeof CHART)[number]["key"];
export type KeyedAccounts = Record<string, string>;

/**
 * Creates any chart account a legal entity is missing (idempotent). An account already using
 * the code takes the key if it is the same kind of account; otherwise the new one gets the
 * next free code. Writes: callers run it as the system.
 */
export async function ensureChart(db: Db, legalEntityId: string) {
  const le = await db.legalEntity.findUniqueOrThrow({ where: { id: legalEntityId }, select: { organizationId: true } });
  const have = await db.ledgerAccount.findMany({ where: { legalEntityId }, select: { id: true, code: true, type: true, systemKey: true } });
  const keyed = new Set(have.map((h) => h.systemKey).filter(Boolean));
  const codes = new Set(have.map((h) => h.code));
  const custodian = async (who: "owner" | "caretaker" | "manager") =>
    (await db.membership.findFirst({ where: { organizationId: le.organizationId, status: "ACTIVE", role: { baseRole: who === "owner" ? "OWNER_ADMIN" : who === "manager" ? "MANAGER" : "HOUSEKEEPING" } }, select: { id: true }, orderBy: { createdAt: "asc" } }))?.id ?? null;
  for (const c of CHART) {
    if (keyed.has(c.key)) continue;
    const same = have.find((h) => h.code === c.code && !h.systemKey && h.type === c.type);
    if (same) {
      await db.ledgerAccount.update({ where: { id: same.id }, data: { systemKey: c.key }, select: { id: true } });
      continue;
    }
    let code = c.code;
    while (codes.has(code)) code = String(Number(code) + 1);
    codes.add(code);
    await db.ledgerAccount.create({
      data: {
        organizationId: le.organizationId, legalEntityId, code, name: c.name, type: c.type, subtype: c.subtype as never, systemKey: c.key, isSystem: true,
        costBehaviour: c.costBehaviour ?? "NOT_APPLICABLE", custodianMembershipId: c.custodian ? await custodian(c.custodian) : null,
      },
      select: { id: true },
    });
  }
}

/** The entity's accounts by key, creating missing ones first (as the system). */
export async function accountsFor(db: Db, legalEntityId: string): Promise<KeyedAccounts> {
  let rows = await db.ledgerAccount.findMany({ where: { legalEntityId, systemKey: { not: null } }, select: { id: true, systemKey: true } });
  if (rows.length < CHART.length) {
    await ensureChart(db, legalEntityId);
    rows = await db.ledgerAccount.findMany({ where: { legalEntityId, systemKey: { not: null } }, select: { id: true, systemKey: true } });
  }
  return Object.fromEntries(rows.map((r) => [r.systemKey!, r.id]));
}

/** Read-only lookup (reports): no writes, missing keys simply absent. */
export async function readAccounts(db: Db, legalEntityId: string): Promise<KeyedAccounts> {
  const rows = await db.ledgerAccount.findMany({ where: { legalEntityId, systemKey: { not: null } }, select: { id: true, systemKey: true } });
  return Object.fromEntries(rows.map((r) => [r.systemKey!, r.id]));
}
