import "server-only";

/**
 * Payment gateway adapter. Razorpay is the only implementation; everything else in the app
 * talks to this interface, so tests run against a local fake that speaks the same HTTP API
 * (tests/support/fake-razorpay.ts) and production talks to api.razorpay.com.
 *
 * Amounts are integer paise, which is also Razorpay's unit for INR.
 */

export type GatewayOrder = { id: string; amount: number; currency: string; status: string; receipt: string | null };
export type GatewayPayment = { id: string; order_id: string | null; amount: number; currency: string; status: string; method?: string; created_at?: number };
export type GatewayLink = { id: string; short_url: string; status: string; amount: number; reference_id: string | null };
export type GatewayRefund = { id: string; payment_id: string; amount: number; status: string };

export interface PaymentGateway {
  readonly provider: "RAZORPAY";
  /** Public key id for the browser checkout; also identifies the merchant account. */
  readonly keyId: string;
  readonly mode: "test" | "live";
  createOrder(input: { amountPaise: number; receipt: string; notes?: Record<string, string> }): Promise<GatewayOrder>;
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
  createPaymentLink(input: {
    amountPaise: number; referenceId: string; description: string; expireBy?: Date; callbackUrl?: string;
    customer: { name: string; contact?: string | null; email?: string | null }; notes?: Record<string, string>;
    notify?: boolean;
  }): Promise<GatewayLink>;
  /** A payment link with what was paid on it (reconciliation when its webhook was missed). */
  fetchPaymentLink(id: string): Promise<{ id: string; status: string; order_id: string | null; payments: { payment_id: string; amount: number; status: string; created_at?: number }[] }>;
  /** Idempotent per `idempotencyKey` (Razorpay's X-Refund-Idempotency). */
  refund(input: { paymentId: string; amountPaise: number; idempotencyKey: string; notes?: Record<string, string> }): Promise<GatewayRefund>;
}

export class GatewayError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
    this.name = "GatewayError";
  }
}

export class PaymentsNotConfigured extends Error {
  constructor() {
    super("Online payments aren't set up yet (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).");
    this.name = "PaymentsNotConfigured";
  }
}

export function razorpayGateway(cfg: { keyId: string; keySecret: string; apiBase?: string; fetchImpl?: typeof fetch }): PaymentGateway {
  const base = (cfg.apiBase ?? "https://api.razorpay.com/v1").replace(/\/$/, "");
  const auth = "Basic " + Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64");
  const f = cfg.fetchImpl ?? fetch;
  async function call<T>(method: "GET" | "POST", path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const res = await f(`${base}${path}`, {
      method,
      headers: { authorization: auth, "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) {
      const desc = (json as { error?: { description?: string } } | null)?.error?.description ?? res.statusText;
      throw new GatewayError(`Razorpay ${method} ${path}: ${desc}`, res.status, json);
    }
    return json as T;
  }
  return {
    provider: "RAZORPAY",
    keyId: cfg.keyId,
    mode: cfg.keyId.startsWith("rzp_live_") ? "live" : "test",
    createOrder: ({ amountPaise, receipt, notes }) =>
      call<GatewayOrder>("POST", "/orders", { amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), notes }),
    fetchOrderPayments: async (orderId) => (await call<{ items: GatewayPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`)).items,
    createPaymentLink: (i) =>
      call<GatewayLink>("POST", "/payment_links", {
        amount: i.amountPaise, currency: "INR", accept_partial: false, reference_id: i.referenceId.slice(0, 40),
        description: i.description.slice(0, 2048),
        customer: { name: i.customer.name, ...(i.customer.contact ? { contact: i.customer.contact } : {}), ...(i.customer.email ? { email: i.customer.email } : {}) },
        notify: { sms: i.notify ?? true, email: i.notify ?? true }, reminder_enable: false, notes: i.notes,
        ...(i.expireBy ? { expire_by: Math.floor(i.expireBy.getTime() / 1000) } : {}),
        ...(i.callbackUrl ? { callback_url: i.callbackUrl, callback_method: "get" } : {}),
      }),
    fetchPaymentLink: async (id) => {
      const l = await call<{ id: string; status: string; order_id: string | null; payments?: { payment_id: string; amount: number; status: string; created_at?: number }[] | null }>("GET", `/payment_links/${encodeURIComponent(id)}`);
      return { id: l.id, status: l.status, order_id: l.order_id, payments: l.payments ?? [] };
    },
    refund: ({ paymentId, amountPaise, idempotencyKey, notes }) =>
      call<GatewayRefund>("POST", `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, speed: "normal", notes }, { "X-Refund-Idempotency": idempotencyKey }),
  };
}

let override: PaymentGateway | null = null;
/** Tests (and only tests) swap the gateway. */
export function setGatewayForTests(g: PaymentGateway | null) {
  override = g;
}

/** The configured gateway, or null when payments aren't set up (the site then falls back to booking requests). */
export function gatewayFromEnv(): PaymentGateway | null {
  if (override) return override;
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return razorpayGateway({ keyId, keySecret, apiBase: process.env.RAZORPAY_API_BASE || undefined });
}

export function requireGateway(): PaymentGateway {
  const g = gatewayFromEnv();
  if (!g) throw new PaymentsNotConfigured();
  return g;
}

export const webhookSecret = () => process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
export const keySecret = () => process.env.RAZORPAY_KEY_SECRET ?? "";
