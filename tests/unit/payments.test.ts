import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { balanceSchedule, cancellationRefund, dueBalanceStep, paymentStateFor, splitTax, spread, upfrontFor } from "@/lib/payments/plan";
import { verifyCheckoutSignature, verifyWebhookSignature } from "@/lib/payments/signature";

describe("advance and full payment", () => {
  it("30% advance rounds up to the rupee and never exceeds the total", () => {
    expect(upfrontFor(1_234_567, "ADVANCE", 3000)).toBe(370_400); // 3,703.70 → 3,704
    expect(upfrontFor(1_234_567, "FULL", 3000)).toBe(1_234_567);
    expect(upfrontFor(1_234_567, "ADVANCE", 0)).toBe(1_234_567); // 0% = full payment only
    expect(upfrontFor(150, "ADVANCE", 3000)).toBe(100); // at least ₹1
    expect(upfrontFor(0, "ADVANCE", 3000)).toBe(0);
  });
  it("payment state follows paid vs due", () => {
    expect(paymentStateFor(1000, 0)).toBe("UNPAID");
    expect(paymentStateFor(1000, 300)).toBe("PARTIALLY_PAID");
    expect(paymentStateFor(1000, 1000)).toBe("PAID");
    expect(paymentStateFor(1000, 1200)).toBe("OVERPAID");
  });
});

describe("splitting a payment for the books", () => {
  it("separates GST in the bill's proportion and always sums back", () => {
    const r = splitTax(30_000, 100_000, 18_000);
    expect(r.taxable + r.tax).toBe(30_000);
    expect(r.tax).toBe(Math.round((30_000 * 18_000) / 118_000));
    expect(splitTax(500, 1000, 0)).toEqual({ taxable: 500, tax: 0 });
  });
  it("spreads revenue across buckets exactly", () => {
    const s = spread(100_001, { accommodation: 70, food: 20, addons: 10 });
    expect(s.accommodation + s.food + s.addons).toBe(100_001);
    expect(spread(500, { accommodation: 0, food: 0, addons: 1 })).toEqual({ accommodation: 0, food: 0, addons: 500 });
  });
});

describe("cancellation refund", () => {
  const tiers = [{ daysBefore: 15, refundPercent: 100 }, { daysBefore: 7, refundPercent: 50 }, { daysBefore: 0, refundPercent: 0 }];
  const c = (today: string, paid: number) => cancellationRefund({ tiers, totalPaise: 100_000, paidPaise: paid, today, checkIn: "2032-01-31" });
  it("applies the tier for the days left (at least N days before)", () => {
    expect(c("2032-01-16", 100_000)).toMatchObject({ daysBefore: 15, refundPercent: 100, refundPaise: 100_000 });
    expect(c("2032-01-17", 100_000)).toMatchObject({ daysBefore: 14, refundPercent: 50, refundPaise: 50_000 });
    expect(c("2032-01-24", 100_000)).toMatchObject({ daysBefore: 7, refundPercent: 50 });
    expect(c("2032-01-25", 100_000)).toMatchObject({ refundPercent: 0, refundPaise: 0 });
  });
  it("only refunds what was paid above the retained part; never charges", () => {
    expect(c("2032-01-17", 30_000).refundPaise).toBe(0); // 50% retained, 30% paid
    expect(c("2032-01-10", 30_000).refundPaise).toBe(30_000);
    expect(cancellationRefund({ tiers: [], totalPaise: 1000, paidPaise: 1000, today: "2032-01-01", checkIn: "2032-02-01" }).refundPaise).toBe(0);
  });
});

describe("balance schedule", () => {
  const steps = balanceSchedule("2032-03-10", 7, [1, 3, 3, 9]);
  it("link 7 days before, reminders at 3 and 1 (reminders before the link are ignored)", () => {
    expect(steps).toEqual([
      { kind: "link", daysBefore: 7, date: "2032-03-03" },
      { kind: "reminder", daysBefore: 3, date: "2032-03-07" },
      { kind: "reminder", daysBefore: 1, date: "2032-03-09" },
    ]);
  });
  it("picks the latest step that's due", () => {
    expect(dueBalanceStep(steps, "2032-03-02")).toBeNull();
    expect(dueBalanceStep(steps, "2032-03-05")?.kind).toBe("link");
    expect(dueBalanceStep(steps, "2032-03-08")?.daysBefore).toBe(3);
  });
});

describe("Razorpay signatures", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({ event: "payment.captured", payload: {} });
  const sig = createHmac("sha256", secret).update(body).digest("hex");
  it("accepts the webhook HMAC over the exact raw body only", () => {
    expect(verifyWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, secret)).toBe(false);
    expect(verifyWebhookSignature(body, sig.replace(/.$/, "0"), secret)).toBe(sig.endsWith("0"));
    expect(verifyWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyWebhookSignature(body, "not-hex", secret)).toBe(false);
    expect(verifyWebhookSignature(body, sig, "")).toBe(false);
  });
  it("checks the checkout signature over order_id|payment_id", () => {
    const s = createHmac("sha256", "key_secret").update("order_1|pay_1").digest("hex");
    expect(verifyCheckoutSignature({ orderId: "order_1", paymentId: "pay_1", signature: s }, "key_secret")).toBe(true);
    expect(verifyCheckoutSignature({ orderId: "order_1", paymentId: "pay_2", signature: s }, "key_secret")).toBe(false);
  });
});

describe("policy wording for guests", async () => {
  const { tierText } = await import("@/server/notify/vars");
  it("reads naturally", () => {
    expect(tierText([{ daysBefore: 0, refundPercent: 0 }, { daysBefore: 15, refundPercent: 100 }, { daysBefore: 7, refundPercent: 50 }]))
      .toBe("15 or more days before check-in: full refund; 7–14 days: 50% refund; under 7 days: no refund");
  });
});
