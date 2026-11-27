/**
 * Pure availability helpers shared by the engine, the calendar and tests.
 * States per unit-night: free | held | confirmed | blocked (PLAN.md §3, your brief).
 */
import { addDays, localDate } from "@/lib/format/dates";

export type CellState = "free" | "held" | "confirmed" | "blocked";
export type ClaimKind = "BOOKING" | "MANUAL_HOLD" | "CHECKOUT_HOLD" | "OWNER_BLOCK" | "MAINTENANCE" | "CHANNEL";

const PRIORITY: Record<CellState, number> = { free: 0, blocked: 1, held: 2, confirmed: 3 };

export function stateOfClaim(kind: ClaimKind): Exclude<CellState, "free"> {
  if (kind === "BOOKING") return "confirmed";
  if (kind === "MANUAL_HOLD" || kind === "CHECKOUT_HOLD") return "held";
  return "blocked";
}

/** The busier of two states wins when a cell has more than one claim. */
export function stronger(a: CellState, b: CellState): CellState {
  return PRIORITY[a] >= PRIORITY[b] ? a : b;
}

/** A hold counts only until it expires; expired holds are free even before the sweeper runs. */
export function claimIsLive(claim: { active: boolean; holdExpiresAt: Date | null }, now: Date): boolean {
  return claim.active && (claim.holdExpiresAt === null || claim.holdExpiresAt > now);
}

/**
 * Calendar dates (nights) a claim occupies, in the property's timezone.
 * A stay 20 Dec 12:30 → 22 Dec 10:30 occupies the nights of 20 and 21 Dec.
 * A same-day claim (a lawn event 10:00–18:00) occupies that one date.
 */
export function claimDates(claim: { startAt: Date; endAt: Date }, tz: string): string[] {
  const first = localDate(claim.startAt, tz);
  const last = localDate(claim.endAt, tz);
  if (last <= first) return [first];
  const out: string[] = [];
  for (let d = first; d < last; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Do two half-open intervals [a, b) and [c, d) overlap? (Same rule as the DB constraint.) */
export function overlaps(a: { start: Date; end: Date }, b: { start: Date; end: Date }): boolean {
  return a.start < b.end && b.start < a.end;
}
