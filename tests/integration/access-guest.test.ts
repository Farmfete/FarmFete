/**
 * A guest cannot read another guest's booking.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { GuestActor } from "@/lib/access/actor";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { runAs } from "@/lib/db/scoped";
import { myBooking, myBookings } from "@/server/guest/bookings";
import { mealBoard } from "@/server/kitchen/meal-board";
import { db, twoGuests } from "../support/actors";

let a: GuestActor, b: GuestActor, aBookings: string[], bBookings: string[];
const asGuest = <T,>(g: GuestActor, fn: Parameters<typeof runAs<T>>[1]) => runAs({ userId: g.userId, dbRole: g.dbRole }, fn);

beforeAll(async () => {
  ({ a, b, aBookings, bBookings } = await twoGuests());
});

describe("a guest cannot read another guest's booking", () => {
  it("guard: my bookings lists only mine", async () => {
    const mine = await myBookings.as(a);
    // abandoned checkouts (HOLD_EXPIRED) are left out of the guest's list
    const shown = await db().booking.findMany({ where: { id: { in: aBookings }, status: { not: "HOLD_EXPIRED" } }, select: { id: true } });
    expect(mine.map((x) => x.id).sort()).toEqual(shown.map((x) => x.id).sort());
  });

  it("guard: another guest's booking code is simply not found", async () => {
    const bCode = (await db().booking.findUniqueOrThrow({ where: { id: bBookings[0] }, select: { code: true } })).code;
    await expect(myBooking.as(a, bCode)).rejects.toBeInstanceOf(NotFound);
    const own = await myBooking.as(b, bCode);
    expect(own.code).toBe(bCode);
  });

  it("database: B's booking, bill, receipts and meals are invisible to A", async () => {
    const id = bBookings[0];
    expect(await asGuest(a, (d) => d.booking.findUnique({ where: { id } }))).toBeNull();
    expect(await asGuest(a, (d) => d.folioLine.findMany({ where: { folio: { bookingId: id } } }))).toEqual([]);
    expect(await asGuest(a, (d) => d.receiptAllocation.findMany({ where: { bookingId: id } }))).toEqual([]);
    expect(await asGuest(a, (d) => d.mealService.findMany({ where: { bookingId: id } }))).toEqual([]);
    expect(await asGuest(a, (d) => d.bookingGuest.findMany({ where: { bookingId: id } }))).toEqual([]);
  });

  it("database: even an unfiltered query returns only A's rows", async () => {
    const rows = await asGuest(a, (d) => d.booking.findMany({ select: { id: true, contactId: true } }));
    expect(rows.length).toBe(aBookings.length);
    expect(new Set(rows.map((r) => r.contactId))).toEqual(new Set(a.contactIds));
    const contacts = await asGuest(a, (d) => d.contact.findMany({ select: { id: true } }));
    expect(contacts.map((c) => c.id)).toEqual([...a.contactIds]);
  });

  it("guests can't reach staff data at all", async () => {
    await expect(mealBoard.as(a)).rejects.toBeInstanceOf(AccessDenied);
    await expect(asGuest(a, (d) => d.journalLine.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
    await expect(asGuest(a, (d) => d.enquiry.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
  });
});
