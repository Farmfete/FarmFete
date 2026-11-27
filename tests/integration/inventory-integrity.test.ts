/**
 * Database-level integrity: the double-booking exclusion constraint, the turnover buffer,
 * manual-hold limits and the booking state machine (PLAN.md §2.3, §2.4, §3).
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { runAs } from "@/lib/db/scoped";
import { addDays, stayTimes } from "@/lib/format/dates";
import { nextBookingCode } from "@/lib/format/booking-code.server";
import { db, seed, staffActor } from "../support/actors";

const T = (ci: string, co: string) => stayTimes(ci, co, { checkInTime: "12:30", checkOutTime: "10:30", bufferMinutes: 120 });

let windowCounter = 0;
async function freeWindow(nights: number) {
  // a distinct date range far in the future per call (2029+, clear of the seed and other files)
  const start = addDays("2029-01-01", windowCounter++ * 10);
  return { ci: start, co: addDays(start, nights) };
}

async function fixture() {
  const s = seed();
  const P = { organizationId: s.organizationId, propertyId: s.propertyId };
  const units = await db().unit.findMany({ where: { propertyId: s.propertyId }, include: { children: { select: { id: true } } } });
  const bySlug = Object.fromEntries(units.map((u) => [u.slug, { ...u, leaves: u.children.length ? u.children.map((c) => c.id) : [u.id] }]));
  // a contact that already has a guest login: these rows bypass booking creation, which is what makes logins
  const contact = await db().contact.findFirstOrThrow({ where: { organizationId: s.organizationId, authUserId: { not: null } }, orderBy: { createdAt: "asc" } });
  async function bookingProduct(slug: string, status: "HELD" | "CONFIRMED" = "CONFIRMED", ci = "2030-01-01", co = "2030-01-02") {
    const t = T(ci, co);
    const b = await db().booking.create({
      data: {
        ...P, code: `TEST-${randomUUID().slice(0, 8)}`, contactId: contact.id, kind: "STAY", status, source: "PHONE",
        startAt: t.startAt, endAt: t.endAt, checkInDate: new Date(`${ci}T00:00:00Z`), checkOutDate: new Date(`${co}T00:00:00Z`),
        adults: 2, policySnapshot: {}, holdExpiresAt: status === "HELD" ? new Date(Date.now() + 3_600_000) : null,
      },
    });
    const bp = await db().bookingUnit.create({ data: { ...P, bookingId: b.id, unitId: bySlug[slug].id, adults: 2 } });
    return { booking: b, bp, units: bySlug[slug].leaves };
  }
  async function claim(bp: { id: string }, units: string[], ci: string, co: string, extra: Record<string, unknown> = {}) {
    const t = T(ci, co);
    return db().$transaction(async (tx) => {
      for (const unitId of units) {
        await tx.resourceClaim.create({
          data: { ...P, unitId, kind: "BOOKING", startAt: t.startAt, endAt: t.endAt, blockedUntil: t.blockedUntil, bookingUnitId: bp.id, ...extra },
        });
      }
    });
  }
  return { P, bySlug, bookingProduct, claim };
}

describe("double-booking is impossible at the database level", () => {
  it("rejects an overlapping claim on the same unit (23P01 exclusion_violation)", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(3);
    const x = await f.bookingProduct("the-nest");
    const y = await f.bookingProduct("the-nest");
    await f.claim(x.bp, x.units, ci, co);
    await expect(f.claim(y.bp, y.units, addDays(ci, 1), addDays(co, 1))).rejects.toThrow(/rc_no_overlap|exclusion|conflicting key/);
  });

  it("allows back-to-back stays: 10:30 checkout + 2h buffer = 12:30 check-in", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(2);
    const x = await f.bookingProduct("the-vanity");
    const y = await f.bookingProduct("the-vanity");
    await f.claim(x.bp, x.units, ci, co);
    await expect(f.claim(y.bp, y.units, co, addDays(co, 2))).resolves.toBeUndefined();
  });

  it("an early check-in inside the cleaning buffer conflicts", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(2);
    const x = await f.bookingProduct("the-vanity");
    const y = await f.bookingProduct("the-vanity");
    await f.claim(x.bp, x.units, ci, co);
    const early = { startAt: new Date(T(co, addDays(co, 1)).startAt.getTime() - 60 * 60_000) }; // 11:30
    await expect(f.claim(y.bp, y.units, co, addDays(co, 1), early)).rejects.toThrow(/rc_no_overlap|exclusion|conflicting key/);
  });

  it("Entire Farm vs a single unit: whichever is second fails as a whole", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(2);
    const nest = await f.bookingProduct("the-nest");
    const farm = await f.bookingProduct("entire-farm");
    await f.claim(nest.bp, nest.units, ci, co);
    await expect(f.claim(farm.bp, farm.units, ci, co)).rejects.toThrow(/rc_no_overlap|exclusion|conflicting key/);
    // nothing partial was left behind for the farm booking
    expect(await db().resourceClaim.count({ where: { bookingUnitId: farm.bp.id } })).toBe(0);
  });

  it("50 concurrent attempts on the same unit and dates produce exactly one winner", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(2);
    const attempts = await Promise.all(Array.from({ length: 50 }, () => f.bookingProduct("papas-villa")));
    const results = await Promise.allSettled(attempts.map((a) => f.claim(a.bp, a.units, ci, co)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("an inactive (released) claim no longer blocks the unit", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(2);
    const x = await f.bookingProduct("the-nest");
    const y = await f.bookingProduct("the-nest");
    await f.claim(x.bp, x.units, ci, co, { active: false, releasedAt: new Date(), releaseReason: "cancelled" });
    await expect(f.claim(y.bp, y.units, ci, co)).resolves.toBeUndefined();
  });

  it("a claim cannot shorten the property's turnover buffer", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(1);
    const x = await f.bookingProduct("the-nest");
    const t = T(ci, co);
    await expect(f.claim(x.bp, x.units, ci, co, { blockedUntil: new Date(t.endAt.getTime() + 30 * 60_000) })).rejects.toThrow(/buffer/);
  });

  it("manual holds can't exceed 24 hours", async () => {
    const f = await fixture();
    const { ci, co } = await freeWindow(1);
    const x = await f.bookingProduct("the-nest", "HELD");
    await expect(
      f.claim(x.bp, x.units, ci, co, { kind: "MANUAL_HOLD", holdExpiresAt: new Date(Date.now() + 30 * 3_600_000) }),
    ).rejects.toThrow(/24 hours/);
  });
});

describe("booking state rules", () => {
  it("can't confirm without verified full payment (B-S04)", async () => {
    const f = await fixture();
    const x = await f.bookingProduct("the-nest", "HELD");
    await db().folio.create({ data: { ...f.P, bookingId: x.booking.id, kind: "STAY" } }).then((folio) =>
      db().folioLine.create({ data: { ...f.P, folioId: folio.id, kind: "ACCOMMODATION", serviceDate: new Date(), description: "night", quantity: 1, unitPricePaise: 500000, amountPaise: 500000, taxPaise: 25000 } }),
    );
    await expect(db().booking.update({ where: { id: x.booking.id }, data: { status: "CONFIRMED" } })).rejects.toThrow(/cannot be confirmed/);
  });

  it("rejects transitions that skip the state machine", async () => {
    const f = await fixture();
    const x = await f.bookingProduct("the-nest", "CONFIRMED");
    await expect(db().booking.update({ where: { id: x.booking.id }, data: { status: "CLOSED" } })).rejects.toThrow(/not allowed/);
  });

  it("app roles can only create bookings as holds", async () => {
    const manager = await staffActor("manager");
    const s = seed();
    // a contact that already has a guest login: these rows bypass booking creation, which is what makes logins
  const contact = await db().contact.findFirstOrThrow({ where: { organizationId: s.organizationId, authUserId: { not: null } }, orderBy: { createdAt: "asc" } });
    const t = T("2031-01-01", "2031-01-02");
    await expect(
      runAs({ userId: manager.userId, dbRole: manager.dbRole }, (d) =>
        d.booking.create({
          data: {
            organizationId: s.organizationId, propertyId: s.propertyId, code: "FF-3101-001", contactId: contact.id, kind: "STAY",
            status: "CONFIRMED", source: "PHONE", startAt: t.startAt, endAt: t.endAt,
            checkInDate: new Date("2031-01-01"), checkOutDate: new Date("2031-01-02"), adults: 2, policySnapshot: {},
          },
          select: { id: true },
        }),
      ),
    ).rejects.toThrow(/start as AWAITING_PAYMENT or HELD/);
  });
});

describe("ledger rules", () => {
  it("unbalanced journal entries are rejected at commit", async () => {
    const s = seed();
    const acct = await db().ledgerAccount.findFirstOrThrow({ where: { code: "1020" } });
    const other = await db().ledgerAccount.findFirstOrThrow({ where: { code: "4010" } });
    await expect(
      db().$transaction(async (tx) => {
        const je = await tx.journalEntry.create({
          data: { organizationId: s.organizationId, legalEntityId: s.legalEntityId, number: `JV/TEST/${randomUUID()}`, effectiveDate: new Date(), memo: "bad", sourceType: "MANUAL" },
        });
        await tx.journalLine.createMany({
          data: [
            { organizationId: s.organizationId, journalEntryId: je.id, accountId: acct.id, debitPaise: 1000 },
            { organizationId: s.organizationId, journalEntryId: je.id, accountId: other.id, creditPaise: 900 },
          ],
        });
      }),
    ).rejects.toThrow(/unbalanced/);
  });

  it("posted journal lines are immutable", async () => {
    const line = await db().journalLine.findFirstOrThrow();
    await expect(db().journalLine.update({ where: { id: line.id }, data: { memo: "edited" } })).rejects.toThrow(/append-only/);
  });
});

describe("booking codes FF-YYMM-###", () => {
  it("allocates distinct consecutive codes under concurrency", async () => {
    const s = seed();
    const at = new Date("2033-05-15T06:00:00Z");
    const codes = await Promise.all(
      Array.from({ length: 20 }, () => db().$transaction((tx) => nextBookingCode(tx, { organizationId: s.organizationId, propertyId: s.propertyId, at }))),
    );
    expect(new Set(codes).size).toBe(20);
    expect([...codes].sort()).toEqual(Array.from({ length: 20 }, (_, i) => `FF-3305-${String(i + 1).padStart(3, "0")}`));
  });

  it("seeded bookings follow the format", async () => {
    const codes = (await db().booking.findMany({ where: { code: { startsWith: "FF-" } }, select: { code: true } })).map((b) => b.code);
    expect(codes.length).toBeGreaterThanOrEqual(40);
    for (const c of codes) expect(c).toMatch(/^FF-\d{2}(0[1-9]|1[0-2])-\d{3,}$/);
  });
});
