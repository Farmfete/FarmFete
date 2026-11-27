import "server-only";
import { defineOp } from "@/lib/access/op";
import { addDays, todayLocal } from "@/lib/format/dates";

/** Arrivals, in-house and departures for today (B-S11). */
export const todayBoard = defineOp({ perm: "booking.checkin" }, async ({ db }, date?: string) => {
  const today = date ?? todayLocal();
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const select = {
    id: true, code: true, status: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, arrivalEta: true,
    specialRequests: true, paymentState: true, balanceDuePaise: true, vehicleNumbers: true, preArrivalSubmittedAt: true,
    contact: { select: { firstName: true, lastName: true, phoneE164: true } },
    bookingUnits: { select: { unit: { select: { name: true } } } },
  } as const;
  // Sequential: one transaction = one connection; parallel queries on it aren't allowed.
  const arrivals = await db.booking.findMany({ where: { checkInDate: d(today), status: { in: ["CONFIRMED", "PRE_ARRIVAL"] } }, select });
  const inHouse = await db.booking.findMany({ where: { status: "CHECKED_IN" }, select });
  const departures = await db.booking.findMany({ where: { checkOutDate: d(today), status: "CHECKED_IN" }, select });
  const upcoming = await db.booking.findMany({
    where: { checkInDate: { gt: d(today), lte: d(addDays(today, 2)) }, status: { in: ["CONFIRMED", "PRE_ARRIVAL"] } },
    select,
    orderBy: { checkInDate: "asc" },
  });
  return { today, arrivals, inHouse, departures, upcoming };
});

/** Unit readiness (rooms tab). */
export const roomsBoard = defineOp({ perm: "booking.checkin" }, async ({ db }) =>
  db.unit.findMany({ select: { id: true, code: true, name: true, readiness: true, bedConfig: true }, orderBy: { sortOrder: "asc" } }),
);
