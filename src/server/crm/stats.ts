import "server-only";
import type { Db } from "@/lib/db/scoped";

/**
 * Client numbers, computed from bookings, payments and reviews (never stored, so they can't
 * drift). Run under the caller's role: someone who can't read payments gets no revenue.
 */

/** A stay counts once the guest has arrived: in the house, checked out or closed. */
export const STAYED = ["CHECKED_IN", "CHECKED_OUT", "CLOSED"] as const;
const LIVE = ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "CLOSED", "PAYMENT_CONFLICT"] as const;

/** contactId → number of stays (for the repeat-guest badge and the repeat discount). */
export async function repeatCounts(db: Db, contactIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(contactIds)];
  if (!ids.length) return new Map();
  const rows = await db.booking.groupBy({ by: ["contactId"], where: { contactId: { in: ids }, status: { in: [...STAYED] } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.contactId, r._count._all]));
}

export type ClientStats = {
  stays: number; nights: number; revenuePaise: number | null; averageSpendPaise: number | null; lastStay: string | null; nextStay: string | null;
  cancellations: number; duesPaise: number | null; preferredUnit: string | null; usualOccasion: string | null; averageRating: number | null; reviews: number;
};

const empty = (): ClientStats => ({ stays: 0, nights: 0, revenuePaise: 0, averageSpendPaise: null, lastStay: null, nextStay: null, cancellations: 0, duesPaise: 0, preferredUnit: null, usualOccasion: null, averageRating: null, reviews: 0 });
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Stats for the given contacts (or every contact with a booking when `contactIds` is omitted). */
export async function clientStats(db: Db, opts: { contactIds?: string[]; money: boolean; today: string }): Promise<Map<string, ClientStats>> {
  const where = opts.contactIds ? { contactId: { in: [...new Set(opts.contactIds)] } } : {};
  const bookings = await db.booking.findMany({
    where: { ...where, status: { notIn: ["HOLD_EXPIRED"] } },
    select: { id: true, contactId: true, status: true, checkInDate: true, checkOutDate: true, occasion: true, ...(opts.money ? { balanceDuePaise: true } : {}), bookingUnits: { select: { unit: { select: { name: true } } } } },
  });
  const out = new Map<string, ClientStats>();
  const nightsByUnit = new Map<string, Map<string, number>>();
  const occasions = new Map<string, Map<string, number>>();
  const bookingContact = new Map<string, string>();
  for (const b of bookings) {
    bookingContact.set(b.id, b.contactId);
    const s = out.get(b.contactId) ?? empty();
    const ci = iso(b.checkInDate);
    const co = iso(b.checkOutDate);
    const n = Math.round((b.checkOutDate.getTime() - b.checkInDate.getTime()) / 86_400_000);
    if ((STAYED as readonly string[]).includes(b.status)) {
      s.stays += 1;
      s.nights += n;
      if (!s.lastStay || co > s.lastStay) s.lastStay = co;
      const u = nightsByUnit.get(b.contactId) ?? new Map<string, number>();
      for (const x of b.bookingUnits) u.set(x.unit.name, (u.get(x.unit.name) ?? 0) + n);
      nightsByUnit.set(b.contactId, u);
    }
    if ((b.status === "CONFIRMED" || b.status === "PRE_ARRIVAL") && ci >= opts.today && (!s.nextStay || ci < s.nextStay)) s.nextStay = ci;
    if (b.status === "CANCELLED" || b.status === "NO_SHOW") s.cancellations += 1;
    if (opts.money && (LIVE as readonly string[]).includes(b.status)) s.duesPaise = (s.duesPaise ?? 0) + ((b as { balanceDuePaise?: number }).balanceDuePaise ?? 0);
    if (b.occasion) {
      const o = occasions.get(b.contactId) ?? new Map<string, number>();
      const k = b.occasion.trim().toLowerCase();
      o.set(k, (o.get(k) ?? 0) + 1);
      occasions.set(b.contactId, o);
    }
    out.set(b.contactId, s);
  }
  const top = (m: Map<string, number> | undefined) => (m && m.size ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : null);
  for (const [id, s] of out) {
    s.preferredUnit = top(nightsByUnit.get(id));
    const occ = top(occasions.get(id));
    s.usualOccasion = occ ? occ.charAt(0).toUpperCase() + occ.slice(1) : null;
  }
  if (opts.money && bookings.length) {
    const ids = bookings.map((b) => b.id);
    const paid = await db.receiptAllocation.groupBy({ by: ["bookingId"], where: { bookingId: { in: ids }, folioId: { not: null }, receipt: { status: "VERIFIED" } }, _sum: { amountPaise: true } });
    const back = await db.refund.groupBy({ by: ["bookingId"], where: { bookingId: { in: ids }, status: "SUCCEEDED", receipt: { purpose: { not: "SECURITY_DEPOSIT" } } }, _sum: { amountPaise: true } });
    for (const r of paid) { const s = out.get(bookingContact.get(r.bookingId)!)!; s.revenuePaise = (s.revenuePaise ?? 0) + (r._sum.amountPaise ?? 0); }
    for (const r of back) { if (!r.bookingId) continue; const s = out.get(bookingContact.get(r.bookingId)!)!; s.revenuePaise = (s.revenuePaise ?? 0) - (r._sum.amountPaise ?? 0); }
  }
  for (const s of out.values()) {
    if (!opts.money) { s.revenuePaise = null; s.duesPaise = null; }
    s.averageSpendPaise = s.revenuePaise !== null && s.stays ? Math.round(s.revenuePaise / s.stays) : null;
  }
  const contactIds = [...out.keys()];
  if (contactIds.length) {
    const reviews = await db.review.findMany({ where: { OR: [{ contactId: { in: contactIds } }, { bookingId: { in: [...bookingContact.keys()] } }] }, select: { rating: true, contactId: true, bookingId: true } });
    const sums = new Map<string, { n: number; t: number }>();
    for (const r of reviews) {
      const c = r.contactId ?? (r.bookingId ? bookingContact.get(r.bookingId) : undefined);
      if (!c) continue;
      const x = sums.get(c) ?? { n: 0, t: 0 };
      x.n += 1; x.t += r.rating;
      sums.set(c, x);
    }
    for (const [c, x] of sums) { const s = out.get(c); if (s) { s.reviews = x.n; s.averageRating = Math.round((x.t / x.n) * 10) / 10; } }
  }
  return out;
}

export const statsFor = (m: Map<string, ClientStats>, id: string) => m.get(id) ?? empty();
