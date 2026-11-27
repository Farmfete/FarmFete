/**
 * Dates and times. Instants are JS Dates (UTC). Calendar dates are "YYYY-MM-DD" strings
 * in the property's timezone. FarmFete is Asia/Kolkata (IST, UTC+05:30, no DST), but the
 * helpers take a timezone so future properties in DST zones work too.
 */

export const IST = "Asia/Kolkata";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parts(instant: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(instant)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset of `tz` from UTC at `instant`, in minutes (IST = +330). */
export function tzOffsetMinutes(instant: Date, tz: string): number {
  const p = parts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

export function assertDate(d: string): void {
  const m = d.match(DATE_RE);
  if (!m) throw new RangeError(`not a YYYY-MM-DD date: ${d}`);
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3]) throw new RangeError(`no such date: ${d}`);
}

/** Local wall-clock date + time in `tz` -> the UTC instant. */
export function zonedToInstant(date: string, time: string, tz: string = IST): Date {
  assertDate(date);
  const t = time.match(TIME_RE);
  if (!t) throw new RangeError(`not an HH:mm time: ${time}`);
  const [y, mo, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, +t[1], +t[2]);
  // Two passes handle offset changes (DST) around the target time.
  let instant = new Date(guess - tzOffsetMinutes(new Date(guess), tz) * 60_000);
  instant = new Date(guess - tzOffsetMinutes(instant, tz) * 60_000);
  return instant;
}

/** The calendar date ("YYYY-MM-DD") of an instant in `tz`. */
export function localDate(instant: Date, tz: string = IST): string {
  const p = parts(instant, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Today's date in `tz`. */
export function todayLocal(tz: string = IST, now: Date = new Date()): string {
  return localDate(now, tz);
}

/** Midnight at the start of `date` in `tz`, as an instant. */
export function startOfLocalDay(date: string, tz: string = IST): Date {
  return zonedToInstant(date, "00:00", tz);
}

/** Calendar arithmetic on YYYY-MM-DD (timezone-free). */
export function addDays(date: string, days: number): string {
  assertDate(date);
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Nights between check-in and check-out dates (check-out exclusive). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  assertDate(checkIn);
  assertDate(checkOut);
  const ms = Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** "YYMM" of an instant in `tz` (booking code month). */
export function yymm(instant: Date, tz: string = IST): string {
  const p = parts(instant, tz);
  return `${pad(p.year % 100)}${pad(p.month)}`;
}

/** Indian financial year label for a date: 2027-02-10 -> "2026-27". */
export function fiscalYear(date: string): string {
  assertDate(date);
  const [y, m] = date.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${pad((start + 1) % 100)}`;
}

/** "18 Nov 2026, 9:05 pm" in `tz`. */
export function formatDateTime(instant: Date, tz: string = IST): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(instant);
}

/** "18 Nov 2026" for a YYYY-MM-DD date. */
export function formatDate(date: string): string {
  assertDate(date);
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export type StayTimes = { startAt: Date; endAt: Date; blockedUntil: Date };

/**
 * Turns a stay's dates into the instants used by ResourceClaim:
 * startAt = check-in date at check-in time, endAt = check-out date at check-out time,
 * blockedUntil = endAt + turnover buffer (PLAN.md §2.4).
 */
export function stayTimes(
  checkIn: string,
  checkOut: string,
  opts: { checkInTime: string; checkOutTime: string; bufferMinutes: number; tz?: string },
): StayTimes {
  const tz = opts.tz ?? IST;
  if (nightsBetween(checkIn, checkOut) < 1) throw new RangeError("check-out must be after check-in");
  const startAt = zonedToInstant(checkIn, opts.checkInTime, tz);
  const endAt = zonedToInstant(checkOut, opts.checkOutTime, tz);
  return { startAt, endAt, blockedUntil: new Date(endAt.getTime() + opts.bufferMinutes * 60_000) };
}
