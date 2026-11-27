import { addDays, nightsBetween } from "@/lib/format/dates";
import { allocate } from "@/lib/pricing/engine";

/**
 * Pure payment arithmetic (integer paise throughout). No I/O, so every rule here is
 * unit-tested and shared by checkout, the webhook, the guest portal and the jobs.
 */

export type PaymentPlan = "FULL" | "ADVANCE";

/** What the guest must pay to confirm. Advances round UP to the rupee so the gate is never missed by a paisa. */
export function upfrontFor(totalPaise: number, plan: PaymentPlan, advanceBp: number): number {
  if (totalPaise <= 0) return 0;
  if (plan === "FULL" || advanceBp <= 0 || advanceBp >= 10_000) return totalPaise;
  const raw = Math.ceil((totalPaise * advanceBp) / 10_000 / 100) * 100;
  return Math.min(Math.max(raw, 100), totalPaise);
}

/** Splits a payment into its taxable part and its GST part, in the same proportion as the bill. */
export function splitTax(amountPaise: number, taxablePaise: number, taxPaise: number): { taxable: number; tax: number } {
  const total = taxablePaise + taxPaise;
  if (total <= 0 || taxPaise <= 0) return { taxable: amountPaise, tax: 0 };
  const tax = Math.round((amountPaise * taxPaise) / total);
  return { taxable: amountPaise - tax, tax };
}

/** Allocates `amount` across revenue buckets in proportion to their weights (largest remainder; sums exactly). */
export function spread<K extends string>(amountPaise: number, weights: Record<K, number>): Record<K, number> {
  const keys = Object.keys(weights).filter((k) => weights[k as K] > 0) as K[];
  const out = Object.fromEntries(Object.keys(weights).map((k) => [k, 0])) as Record<K, number>;
  if (!keys.length || amountPaise === 0) return out;
  const parts = allocate(amountPaise, keys.map((k) => weights[k]));
  keys.forEach((k, i) => (out[k] = parts[i]));
  return out;
}

export type CancellationTier = { daysBefore: number; refundPercent: number };

/**
 * Cancellation refund. Tiers are read as "cancelled at least `daysBefore` days before
 * check-in → `refundPercent` of the stay is refundable". The guest keeps whatever they
 * paid above the amount the property retains; nothing is ever charged on cancellation.
 */
export function cancellationRefund(args: {
  tiers: CancellationTier[];
  totalPaise: number;
  paidPaise: number;
  today: string;
  checkIn: string;
}): { daysBefore: number; refundPercent: number; retainedPaise: number; refundPaise: number } {
  const daysBefore = Math.max(0, nightsBetween(args.today, args.checkIn));
  const tiers = [...args.tiers].sort((a, b) => b.daysBefore - a.daysBefore);
  const tier = tiers.find((t) => daysBefore >= t.daysBefore);
  const refundPercent = tier ? Math.min(100, Math.max(0, tier.refundPercent)) : 0;
  const retainedPaise = args.totalPaise - Math.floor((args.totalPaise * refundPercent) / 100);
  const refundPaise = Math.max(0, args.paidPaise - retainedPaise);
  return { daysBefore, refundPercent, retainedPaise, refundPaise };
}

export type BalanceStep = { kind: "link" | "reminder"; daysBefore: number; date: string };

/** When the balance link and its reminders go out, for a check-in date. */
export function balanceSchedule(checkIn: string, linkDaysBefore: number, reminderDays: number[]): BalanceStep[] {
  const steps: BalanceStep[] = [{ kind: "link", daysBefore: linkDaysBefore, date: addDays(checkIn, -linkDaysBefore) }];
  for (const d of [...new Set(reminderDays)].filter((d) => d < linkDaysBefore && d >= 0).sort((a, b) => b - a)) {
    steps.push({ kind: "reminder", daysBefore: d, date: addDays(checkIn, -d) });
  }
  return steps;
}

/** The step due today (the job runs daily; a missed day catches up with the latest step that's due). */
export function dueBalanceStep(steps: BalanceStep[], today: string): BalanceStep | null {
  const due = steps.filter((s) => s.date <= today);
  return due.length ? due[due.length - 1] : null;
}

/** Payment state from what is owed and what has been paid (net of refunds). */
export function paymentStateFor(duePaise: number, paidPaise: number): "UNPAID" | "PARTIALLY_PAID" | "PAID" | "OVERPAID" {
  if (paidPaise <= 0) return "UNPAID";
  if (paidPaise < duePaise) return "PARTIALLY_PAID";
  if (paidPaise === duePaise) return "PAID";
  return "OVERPAID";
}
