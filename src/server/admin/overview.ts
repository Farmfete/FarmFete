import type { StaffActor } from "@/lib/access/actor";
import "server-only";
import { defineOp } from "@/lib/access/op";
import { addDays, todayLocal } from "@/lib/format/dates";

/** Owner overview: counts for the next 30 days (DASH-01 stub) and cash position (DASH-04 stub). */
export const ownerOverview = defineOp({ perm: ["property.read", "books.read"], all: true }, async ({ db }) => {
  const today = todayLocal();
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const next30 = await db.booking.count({ where: { checkInDate: { gte: d(today), lt: d(addDays(today, 30)) }, status: { in: ["CONFIRMED", "PRE_ARRIVAL", "HELD"] } } });
  const inHouse = await db.booking.count({ where: { status: "CHECKED_IN" } });
  const openEnquiries = await db.enquiry.count({ where: { status: { in: ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION"] } } });
  const balances = await db.$queryRaw<{ code: string; name: string; balancePaise: number }[]>`
      SELECT la.code, la.name, COALESCE(SUM(jl."debitPaise" - jl."creditPaise"), 0)::int AS "balancePaise"
        FROM "LedgerAccount" la LEFT JOIN "JournalLine" jl ON jl."accountId" = la.id
       WHERE la.subtype IN ('CASH', 'BANK', 'GATEWAY_CLEARING')
       GROUP BY la.code, la.name ORDER BY la.code`;
  return { next30, inHouse, openEnquiries, balances };
});

// Scoped to the organisation explicitly so Postgres walks the (organizationId, createdAt) index
// and stops after `take` rows; RLS alone would check every row of a five-year log (ADR-0013).
export const auditTrail = defineOp({ perm: "audit.read" }, async ({ db, actor }, take: number = 50) =>
  db.auditLog.findMany({ where: { organizationId: (actor as StaffActor).organizationId }, orderBy: { createdAt: "desc" }, take: Math.min(500, take) }),
);
