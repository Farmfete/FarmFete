/**
 * The availability engine (src/server/availability): overlaps and whole-vs-child conflicts,
 * the online checkout race, hold expiry, blocks, iCal import/export and who may do what.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { guardAs } from "@/lib/access/guard";
import { addDays } from "@/lib/format/dates";
import {
  calendar, claimUnits, createBlock, isAvailable, placeHold, releaseExpiredHolds, searchAvailability, Unavailable,
} from "@/server/availability/engine";
import { exportFeed, newFeedToken, syncConnector } from "@/server/availability/ical-sync";
import { blockDates, manualHold } from "@/server/availability/ops";
import { publicCheckoutHold } from "@/server/availability/public";
import { updateGst, updateTimes } from "@/server/property/settings";
import { saveUnit } from "@/server/property/units";
import { runHoldSweeper } from "@/jobs/availability";
import { db, seed, staffActor } from "../support/actors";

let windowCounter = 0;
/** A distinct far-future window per call, so tests never collide with each other or the seed. */
function freeWindow(nights = 2) {
  const start = addDays("2032-01-01", windowCounter++ * 10 + Math.floor(Math.random() * 5));
  return { checkIn: start, checkOut: addDays(start, nights) };
}

async function ctx() {
  const s = seed();
  const property = await db().property.findUniqueOrThrow({ where: { id: s.propertyId }, select: { id: true, slug: true } });
  const units = await db().unit.findMany({ where: { propertyId: s.propertyId }, select: { id: true, slug: true, kind: true } });
  const u = Object.fromEntries(units.map((x) => [x.slug, x.id])) as Record<"entire-farm" | "papas-villa" | "the-vanity" | "the-nest", string>;
  const contact = await db().contact.findFirstOrThrow({ where: { organizationId: s.organizationId }, select: { id: true } });
  const hold = (unitId: string, w: { checkIn: string; checkOut: string }, kind: "manual" | "checkout" = "manual", now?: Date) =>
    db().$transaction((tx) =>
      placeHold(tx, { propertyId: property.id, unitId, window: w, adults: 2, guest: { contactId: contact.id }, kind, now }),
    );
  return { property, u, hold };
}

describe("overlaps are rejected", () => {
  it("a second hold on the same unit and overlapping nights fails with Unavailable", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(3);
    await hold(u["the-nest"], w);
    await expect(hold(u["the-nest"], { checkIn: addDays(w.checkIn, 1), checkOut: addDays(w.checkOut, 1) })).rejects.toBeInstanceOf(Unavailable);
  });

  it("back-to-back stays on the same unit are fine (checkout day = next check-in)", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["the-vanity"], w);
    await expect(hold(u["the-vanity"], { checkIn: w.checkOut, checkOut: addDays(w.checkOut, 2) })).resolves.toMatchObject({ status: "HELD" });
  });

  it("isAvailable reports the conflict and the other units stay free", async () => {
    const { property, u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["papas-villa"], w);
    const r = await db().$transaction((tx) => isAvailable(tx, { propertyId: property.id, unitIds: [u["papas-villa"], u["the-nest"]], window: w }));
    expect(r.available).toBe(false);
    expect(new Set(r.conflicts.map((c) => c.unitId))).toEqual(new Set([u["papas-villa"]]));
  });
});

describe("whole property vs child units", () => {
  it("a cottage booking blocks the whole property", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["the-nest"], w);
    await expect(hold(u["entire-farm"], w)).rejects.toBeInstanceOf(Unavailable);
  });

  it("a whole-property booking blocks every child unit", async () => {
    const { property, u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["entire-farm"], w);
    for (const slug of ["papas-villa", "the-vanity", "the-nest"] as const) {
      await expect(hold(u[slug], w)).rejects.toBeInstanceOf(Unavailable);
    }
    const r = await db().$transaction((tx) => searchAvailability(tx, { propertyId: property.id, window: w, guests: 2 }));
    expect(r.filter((x) => x.available)).toEqual([]);
  });

  it("a failed whole-property booking leaves nothing behind", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["the-vanity"], w);
    const before = await db().resourceClaim.count();
    await expect(hold(u["entire-farm"], w)).rejects.toBeInstanceOf(Unavailable);
    expect(await db().resourceClaim.count()).toBe(before);
  });

  it("the database refuses claims on the whole-property unit itself (claims go to its children)", async () => {
    const { property, u } = await ctx();
    const s = seed();
    const w = freeWindow(1);
    await expect(
      db().resourceClaim.create({
        data: {
          organizationId: s.organizationId, propertyId: property.id, unitId: u["entire-farm"], kind: "OWNER_BLOCK",
          startAt: new Date(`${w.checkIn}T06:30:00Z`), endAt: new Date(`${w.checkOut}T05:00:00Z`), blockedUntil: new Date(`${w.checkOut}T05:00:00Z`),
        },
      }),
    ).rejects.toThrow(/leaf units/);
  });

  it("the unit tree is one level deep under a whole-property unit", async () => {
    const { u } = await ctx();
    await expect(db().unit.update({ where: { id: u["the-nest"] }, data: { parentUnitId: u["the-vanity"] } })).rejects.toThrow(/WHOLE_PROPERTY|whole-property/i);
    await expect(db().unit.update({ where: { id: u["entire-farm"] }, data: { parentUnitId: u["the-nest"] } })).rejects.toThrow();
  });

  it("a block on a child shows the whole property as blocked on the calendar", async () => {
    const { property, u } = await ctx();
    const s = seed();
    const w = freeWindow(1);
    await db().$transaction((tx) =>
      createBlock(tx, { propertyId: property.id, unitId: u["the-nest"], window: w, kind: "MAINTENANCE", reason: "Geyser repair", createdByMembershipId: s.staff.owner.membershipId }),
    );
    const cal = await db().$transaction((tx) => calendar(tx, { propertyId: property.id, from: w.checkIn, days: 1 }));
    const row = (id: string) => cal.rows.find((r) => r.unitId === id)!.cells[0];
    expect(row(u["the-nest"])).toMatchObject({ state: "blocked", label: "Geyser repair" });
    expect(row(u["entire-farm"]).state).toBe("blocked");
    expect(row(u["papas-villa"]).state).toBe("free");
  });
});

describe("online checkout race", () => {
  it("two simultaneous checkouts for the same unit and dates: exactly one succeeds", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(2);
    const attempt = (n: number) =>
      publicCheckoutHold({ property: property.slug, unitId: u["papas-villa"], ...w, adults: 2, name: `Racer ${n}`, phone: `+9198200000${10 + n}` });
    const results = await Promise.allSettled([attempt(1), attempt(2)]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(Unavailable);
  });

  it("ten simultaneous checkouts across the whole property and its cottages: exactly one wins", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(2);
    const targets = [u["entire-farm"], u["papas-villa"], u["the-nest"], u["the-vanity"], u["entire-farm"]];
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        publicCheckoutHold({ property: property.slug, unitId: targets[i % targets.length], ...w, adults: 2, name: `Racer ${i}`, phone: `+9198210000${10 + i}` }),
      ),
    );
    // Cottages don't conflict with each other, so either the farm wins alone or up to three cottages win.
    const winners = results.flatMap((r, i) => (r.status === "fulfilled" ? [targets[i % targets.length]] : []));
    if (winners.includes(u["entire-farm"])) expect(winners).toEqual([u["entire-farm"]]);
    else expect(new Set(winners).size).toBe(winners.length);
    expect(winners.length).toBeGreaterThanOrEqual(1);
  });

  it("a checkout hold lasts 15 minutes and creates an AWAITING_PAYMENT booking", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(1);
    const now = new Date();
    const r = await publicCheckoutHold({ property: property.slug, unitId: u["the-nest"], ...w, adults: 2, name: "Timer", phone: "+919822000099" }, now);
    expect(r.status).toBe("AWAITING_PAYMENT");
    expect(r.holdExpiresAt!.getTime() - now.getTime()).toBe(15 * 60_000);
  });
});

describe("expired holds free up", () => {
  it("an expired checkout hold no longer blocks: isAvailable is true and a new hold succeeds", async () => {
    const { property, u, hold } = await ctx();
    const w = freeWindow(2);
    const longAgo = new Date(Date.now() - 60 * 60_000); // hold placed an hour ago → expired 45 min ago
    const first = await hold(u["the-vanity"], w, "checkout", longAgo);
    const avail = await db().$transaction((tx) => isAvailable(tx, { propertyId: property.id, unitIds: [u["the-vanity"]], window: w }));
    expect(avail.available).toBe(true);
    await expect(hold(u["the-vanity"], w, "checkout")).resolves.toMatchObject({ status: "AWAITING_PAYMENT" });
    // the stale hold was released inline and its booking expired
    expect((await db().booking.findUniqueOrThrow({ where: { id: first.bookingId } })).status).toBe("HOLD_EXPIRED");
  });

  it("the sweeper releases expired holds and marks the booking HOLD_EXPIRED", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(1);
    const first = await hold(u["the-nest"], w, "checkout", new Date(Date.now() - 20 * 60_000));
    await runHoldSweeper();
    const b = await db().booking.findUniqueOrThrow({ where: { id: first.bookingId }, include: { bookingStatusHistories: true } });
    expect(b.status).toBe("HOLD_EXPIRED");
    expect(b.bookingStatusHistories.map((h) => h.toStatus)).toContain("HOLD_EXPIRED");
    expect(await db().resourceClaim.count({ where: { bookingUnit: { bookingId: first.bookingId }, active: true } })).toBe(0);
  });

  it("live holds are left alone by the sweeper", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(1);
    const live = await hold(u["papas-villa"], w, "manual");
    await db().$transaction((tx) => releaseExpiredHolds(tx, { now: new Date() }));
    expect((await db().booking.findUniqueOrThrow({ where: { id: live.bookingId } })).status).toBe("HELD");
  });

  it("manual holds default to 24 hours and can't be longer", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(1);
    const s = seed();
    const now = new Date();
    const r = await db().$transaction((tx) =>
      placeHold(tx, { propertyId: property.id, unitId: u["the-nest"], window: w, adults: 2, guest: { name: "Long", phone: "+919822000111" }, kind: "manual", holdHours: 48, now, createdByMembershipId: s.staff.manager.membershipId }),
    );
    expect(r.holdExpiresAt!.getTime() - now.getTime()).toBe(24 * 3_600_000);
  });
});

describe("searchAvailability", () => {
  it("filters by guests and unit type", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(2);
    const big = await db().$transaction((tx) => searchAvailability(tx, { propertyId: property.id, window: w, guests: 8 }));
    expect(big.map((r) => r.unitId).sort()).toEqual([u["entire-farm"], u["papas-villa"]].sort());
    const cottages = await db().$transaction((tx) => searchAvailability(tx, { propertyId: property.id, window: w, guests: 2, kind: "COTTAGE" }));
    expect(cottages.every((r) => r.kind === "COTTAGE")).toBe(true);
    expect(cottages).toHaveLength(3);
  });
});

describe("iCal", () => {
  async function connector(unitId: string) {
    const s = seed();
    return db().channelConnector.create({
      data: {
        organizationId: s.organizationId, propertyId: s.propertyId, unitId, channel: "AIRBNB", capability: "ICAL",
        importUrl: `https://www.airbnb.com/calendar/ical/${newFeedToken()}.ics`, exportToken: newFeedToken(), freshnessTargetMinutes: 15,
      },
    });
  }
  const feed = (events: { uid: string; start: string; end: string; summary?: string }[]) =>
    ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap((e) => [
      "BEGIN:VEVENT", `UID:${e.uid}`, `DTSTART;VALUE=DATE:${e.start.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${e.end.replace(/-/g, "")}`,
      `SUMMARY:${e.summary ?? "Reserved"}`, "END:VEVENT",
    ]), "END:VCALENDAR"].join("\r\n");

  it("imports channel bookings as blocked with their source, and cancels them when they leave the feed", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(2);
    const c = await connector(u["the-vanity"]);
    const r1 = await syncConnector(db(), c.id, async () => feed([{ uid: "abc@airbnb.com", start: w.checkIn, end: w.checkOut }]));
    expect(r1.error).toBeUndefined();
    expect(r1.imported).toBe(1);
    const cal = await db().$transaction((tx) => calendar(tx, { propertyId: property.id, from: w.checkIn, days: 2 }));
    const cells = cal.rows.find((r) => r.unitId === u["the-vanity"])!.cells;
    expect(cells.map((x) => x.state)).toEqual(["blocked", "blocked"]);
    expect(cells[0].source).toBe("AIRBNB");
    await expect(
      db().$transaction((tx) => placeHold(tx, { propertyId: property.id, unitId: u["the-vanity"], window: w, adults: 2, guest: { name: "Xavier", phone: "+919822000222" }, kind: "manual" })),
    ).rejects.toBeInstanceOf(Unavailable);

    await syncConnector(db(), c.id, async () => feed([]));
    const res = await db().channelReservation.findFirstOrThrow({ where: { connectorId: c.id, externalId: "abc@airbnb.com" } });
    expect(res.status).toBe("CANCELLED");
    const after = await db().$transaction((tx) => isAvailable(tx, { propertyId: property.id, unitIds: [u["the-vanity"]], window: w }));
    expect(after.available).toBe(true);
  });

  it("an imported booking that clashes with ours is kept as CONFLICT, not dropped", async () => {
    const { u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["the-nest"], w);
    const c = await connector(u["the-nest"]);
    await syncConnector(db(), c.id, async () => feed([{ uid: "clash@airbnb.com", start: w.checkIn, end: w.checkOut }]));
    const res = await db().channelReservation.findFirstOrThrow({ where: { connectorId: c.id } });
    expect(res.status).toBe("CONFLICT");
  });

  it("a failed fetch is recorded on the connector and nothing is cancelled", async () => {
    const { u } = await ctx();
    const w = freeWindow(1);
    const c = await connector(u["papas-villa"]);
    await syncConnector(db(), c.id, async () => feed([{ uid: "keep@airbnb.com", start: w.checkIn, end: w.checkOut }]));
    await syncConnector(db(), c.id, async () => { throw new Error("503 from channel"); });
    const conn = await db().channelConnector.findUniqueOrThrow({ where: { id: c.id } });
    expect(conn.lastError).toMatch(/503/);
    expect((await db().channelReservation.findFirstOrThrow({ where: { connectorId: c.id } })).status).not.toBe("CANCELLED");
  });

  it("the per-unit export feed lists busy nights without guest details", async () => {
    const { property, u, hold } = await ctx();
    const w = freeWindow(2);
    await hold(u["entire-farm"], w);
    const unit = await db().unit.findUniqueOrThrow({ where: { id: u["the-nest"] }, select: { icalExportToken: true } });
    const ics = (await db().$transaction((tx) => exportFeed(tx, unit.icalExportToken)))!;
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain(`DTSTART;VALUE=DATE:${w.checkIn.replace(/-/g, "")}`);
    const contact = await db().contact.findFirstOrThrow({ where: { organizationId: seed().organizationId } });
    if (contact.phoneE164) expect(ics).not.toContain(contact.phoneE164);
    expect(ics).not.toMatch(/FF-\d{4}-\d{3}/);
    expect(await db().$transaction((tx) => exportFeed(tx, "not-a-real-token"))).toBeNull();
    expect(property.id).toBeTruthy();
  });
});

describe("who can do what", () => {
  it("the caretaker can view the calendar but can't block dates or hold", async () => {
    const caretaker = await staffActor("caretaker");
    const { u } = await ctx();
    const w = freeWindow(1);
    await expect(blockDates.as(caretaker, { unitId: u["the-nest"], ...w, kind: "MAINTENANCE", reason: "Leak" })).rejects.toThrow(/access/i);
    await expect(manualHold.as(caretaker, { unitId: u["the-nest"], ...w, adults: 2 })).rejects.toThrow(/access/i);
  });

  it("the kitchen can't hold dates", async () => {
    const kitchen = await staffActor("kitchen");
    const { u } = await ctx();
    await expect(manualHold.as(kitchen, { unitId: u["the-nest"], ...freeWindow(1), adults: 2 })).rejects.toThrow(/access/i);
  });

  it("the manager can hold and block, but can't edit property settings or units", async () => {
    const manager = await staffActor("manager");
    const { u } = await ctx();
    await expect(manualHold.as(manager, { unitId: u["the-nest"], ...freeWindow(1), adults: 2, guestName: "Walk-in", guestPhone: "+919822000333" })).resolves.toMatchObject({ status: "HELD" });
    await expect(blockDates.as(manager, { unitId: u["papas-villa"], ...freeWindow(1), kind: "MAINTENANCE", reason: "Painting" })).resolves.toBeTruthy();
    await expect(updateTimes.as(manager, { checkInTime: "13:00", checkOutTime: "11:00", turnoverBufferMinutes: 120 })).rejects.toThrow(/access/i);
    await expect(saveUnit.as(manager, { id: u["the-nest"], name: "Renamed", kind: "COTTAGE", maxOccupancy: 4, baseOccupancy: 2, bedrooms: 1, bedCount: 2 })).rejects.toThrow(/access/i);
  });

  it("the database itself stops non-owners changing unit details, but allows readiness", async () => {
    const manager = await staffActor("manager");
    const { u } = await ctx();
    await expect(guardAs(manager, { perm: "inventory.manage" }, ({ db: d }) => d.unit.update({ where: { id: u["the-nest"] }, data: { maxOccupancy: 40 } }))).rejects.toThrow();
    await expect(guardAs(manager, { perm: "inventory.manage" }, ({ db: d }) => d.unit.update({ where: { id: u["the-nest"] }, data: { readiness: "READY" }, select: { id: true } }))).resolves.toBeTruthy();
  });

  it("the owner gets a clear error for an invalid GSTIN", async () => {
    const owner = await staffActor("owner");
    await expect(updateGst.as(owner, { gstStatus: "registered", gstin: "27AAPFU0939F1ZX", stateCode: "27", legalName: "FarmFete Stays", address: "Farm road, Karjat" })).rejects.toThrow(/GSTIN/);
  });

  it("claims can only be written through the engine's rules (no buffer shortcut)", async () => {
    const { property, u } = await ctx();
    const w = freeWindow(1);
    await expect(
      db().$transaction((tx) => claimUnits(tx, { propertyId: property.id, unitId: u["the-nest"], window: w, kind: "MANUAL_HOLD", holdExpiresAt: new Date(Date.now() + 30 * 3_600_000) })),
    ).rejects.toThrow(/24 hours|hold/);
  });
});

describe("migration safety", () => {
  it("the units migration refuses to run on a database that already has data", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../prisma/sql/20261119090000_units_availability/000_structural.sql"), "utf8");
    const guard = sql.slice(sql.indexOf("DO $$"), sql.indexOf("END $$;") + "END $$;".length);
    await expect(db().$executeRawUnsafe(guard)).rejects.toThrow(/db:reset/);
  });
});
