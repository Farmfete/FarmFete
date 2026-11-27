import "server-only";
import { defineOp } from "@/lib/access/op";
import { NotFound } from "@/lib/access/errors";
import { addDays, todayLocal } from "@/lib/format/dates";
import { stayAccount } from "@/server/payments/settle";

const GUEST = { audience: ["guest" as const] };
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The signed-in guest's bookings. RLS limits rows to their own contact(s). */
export const myBookings = defineOp(GUEST, async ({ db }) => {
  const rows = await db.booking.findMany({
    where: { status: { notIn: ["HOLD_EXPIRED"] } },
    select: {
      id: true, code: true, status: true, paymentState: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      bookingUnits: { select: { unit: { select: { name: true, slug: true } } } },
    },
    orderBy: { checkInDate: "desc" },
  });
  const out = [];
  for (const b of rows) {
    const acct = await stayAccount(db, b.id);
    out.push({ ...b, checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate), balancePaise: acct.balancePaise, duePaise: acct.duePaise });
  }
  return out;
});

/** One booking by code, with its bill, payments, requests and what the guest can do next. Another guest's code is simply not found. */
export const myBooking = defineOp(GUEST, async ({ db }, code: string) => {
  const b = await db.booking.findFirst({
    where: { code: code.toUpperCase() },
    select: {
      id: true, code: true, status: true, paymentState: true, paymentPlan: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      arrivalEta: true, occasion: true, specialRequests: true, vehicleNumbers: true, preArrivalSubmittedAt: true, billingGstin: true, propertyId: true,
      property: { select: { name: true, checkInTime: true, checkOutTime: true, preArrivalOpensDays: true, timezone: true, phone: true, mapUrl: true } },
      bookingUnits: { select: { unitId: true, unit: { select: { name: true, slug: true } }, mealPlan: { select: { code: true, name: true } } } },
      bookingGuests: { select: { fullName: true, age: true, diet: true, allergyNotes: true, isPrimary: true, isForeignNational: true, nationality: true, guestIdDocuments: { where: { deletedAt: null }, select: { idType: true, idLast4: true } } }, orderBy: { isPrimary: "desc" } },
      folios: {
        select: {
          kind: true,
          folioLines: { where: { voidedAt: null }, select: { kind: true, description: true, serviceDate: true, amountPaise: true, taxPaise: true, taxRateBp: true }, orderBy: { serviceDate: "asc" } },
        },
      },
      mealServices: { where: { status: { not: "CANCELLED" } }, select: { date: true, mealType: true, dietCounts: true }, orderBy: [{ date: "asc" }, { mealType: "asc" }] },
      paymentIntents: { where: { status: { in: ["CREATED", "PENDING"] }, kind: "BALANCE", shortUrl: { not: null } }, select: { shortUrl: true, amountPaise: true }, take: 1, orderBy: { createdAt: "desc" } },
      bookingChangeRequests: { select: { id: true, kind: true, status: true, createdAt: true, decisionNote: true, differencePaise: true }, orderBy: { createdAt: "desc" }, take: 5 },
      refunds: { select: { status: true, amountPaise: true, createdAt: true }, orderBy: { createdAt: "desc" } },
      review: { select: { rating: true } },
    },
  });
  if (!b) throw new NotFound("Booking not found");
  const receipts = await db.receipt.findMany({
    where: { status: "VERIFIED", receiptAllocations: { some: { bookingId: b.id } } },
    select: { id: true, receiptNumber: true, amountPaise: true, receivedAt: true, method: true },
    orderBy: { receivedAt: "asc" },
  });
  const account = await stayAccount(db, b.id);
  const today = todayLocal(b.property.timezone);
  const checkIn = iso(b.checkInDate);
  const opensOn = addDays(checkIn, -b.property.preArrivalOpensDays);
  const upcoming = ["CONFIRMED", "PRE_ARRIVAL"].includes(b.status);
  return {
    ...b, checkIn, checkOut: iso(b.checkOutDate), receipts, account, today,
    can: {
      payBalance: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"].includes(b.status) && account.balancePaise >= 100,
      preArrival: upcoming && today >= opensOn && today <= checkIn,
      preArrivalOpensOn: opensOn,
      change: upcoming && !b.bookingChangeRequests.some((r) => r.status === "PENDING"),
      cancel: upcoming && !b.bookingChangeRequests.some((r) => r.status === "PENDING"),
      review: ["CHECKED_OUT", "CLOSED"].includes(b.status) && !b.review,
      rebook: ["CHECKED_OUT", "CLOSED", "CANCELLED", "NO_SHOW"].includes(b.status),
    },
  };
});
