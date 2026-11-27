import "server-only";
import { defineOp } from "@/lib/access/op";
import { addDays, todayLocal } from "@/lib/format/dates";

/** DASH-01: stays overlapping today .. today+29 (not just arrivals). */
export const next30Bookings = defineOp({ perm: "booking.read" }, async ({ db }) => {
  const today = todayLocal();
  const start = new Date(`${today}T00:00:00Z`);
  const end = new Date(`${addDays(today, 30)}T00:00:00Z`);
  return db.booking.findMany({
    where: { checkInDate: { lt: end }, checkOutDate: { gt: start }, status: { notIn: ["HOLD_EXPIRED"] } },
    select: {
      id: true, code: true, status: true, paymentState: true, source: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      contact: { select: { firstName: true, lastName: true } },
      bookingUnits: { select: { unit: { select: { name: true } }, ratePlan: { select: { name: true } } } },
    },
    orderBy: { checkInDate: "asc" },
  });
});

export const openEnquiries = defineOp({ perm: "crm.read" }, async ({ db }) =>
  db.enquiry.findMany({
    where: { status: { in: ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION"] } },
    select: {
      id: true, name: true, phoneE164: true, channel: true, status: true, productInterest: true, adults: true, nextFollowUpAt: true,
      enquiryDates: { select: { startDate: true, endDate: true, isPrimary: true }, orderBy: { startDate: "asc" } },
    },
    orderBy: [{ nextFollowUpAt: "asc" }, { createdAt: "desc" }],
  }),
);

export const pendingApprovals = defineOp({ perm: "expense.approve" }, async ({ db }) => {
  const expenses = await db.expense.findMany({
      where: { status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] } },
      select: { id: true, description: true, totalPaise: true, incurredAt: true, spentBy: { select: { displayName: true } } },
      orderBy: { incurredAt: "desc" },
    });
  const receipts = await db.receipt.findMany({
      where: { status: "PENDING_VERIFICATION" },
      select: { id: true, method: true, amountPaise: true, receivedAt: true, payerReference: true },
      orderBy: { receivedAt: "desc" },
    });
  return { expenses, receipts };
});
