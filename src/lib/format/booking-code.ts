/**
 * Booking IDs: FF-YYMM-### (e.g. FF-2611-007). YYMM is the month the booking was created,
 * in the property's timezone; ### is a per-property monthly counter starting at 001.
 * The counter widens to 4+ digits after 999 bookings in a month (FF-2611-1000) rather
 * than wrapping or failing.
 */

export const BOOKING_CODE_RE = /^([A-Z]{2,5})-(\d{2})(\d{2})-(\d{3,})$/;

export function formatBookingCode(prefix: string, yymm: string, seq: number): string {
  if (!/^[A-Z]{2,5}$/.test(prefix)) throw new RangeError(`bad prefix ${prefix}`);
  if (!/^\d{2}(0[1-9]|1[0-2])$/.test(yymm)) throw new RangeError(`bad YYMM ${yymm}`);
  if (!Number.isSafeInteger(seq) || seq < 1) throw new RangeError(`bad sequence ${seq}`);
  return `${prefix}-${yymm}-${String(seq).padStart(3, "0")}`;
}

export function parseBookingCode(code: string): { prefix: string; year: number; month: number; seq: number } | null {
  const m = code.trim().toUpperCase().match(BOOKING_CODE_RE);
  if (!m) return null;
  const month = Number(m[3]);
  if (month < 1 || month > 12) return null;
  return { prefix: m[1], year: 2000 + Number(m[2]), month, seq: Number(m[4]) };
}

/** NumberSequence key for a property's booking counter in a month. */
export function bookingSequenceKey(propertyId: string, yymm: string): string {
  return `booking:${propertyId}:${yymm}`;
}
