/**
 * A local stand-in for Razorpay's test mode: the same REST endpoints the adapter calls
 * (orders, order payments, payment links, refunds), Basic auth with the key pair, and helpers
 * that "pay" an order and return the webhook Razorpay would send, signed with the webhook
 * secret exactly as Razorpay signs it. The app code under test can't tell the difference.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { hmacHex } from "@/lib/payments/signature";
import { razorpayGateway, type PaymentGateway } from "@/server/payments/gateway";

const rid = (p: string) => `${p}_${randomBytes(7).toString("hex")}`;

type Order = { id: string; amount: number; currency: string; status: string; receipt: string | null; notes?: unknown };
type Payment = { id: string; order_id: string; amount: number; currency: string; status: string; method: string; created_at: number };
type Link = { id: string; short_url: string; status: string; amount: number; reference_id: string | null; order_id: string | null };
type Refund = { id: string; payment_id: string; amount: number; status: string; notes?: Record<string, string> };

export type FakeRazorpay = {
  url: string;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  gateway: PaymentGateway;
  orders: Map<string, Order>;
  links: Map<string, Link>;
  refunds: Map<string, Refund>;
  calls: string[];
  /** Captures a payment on an order; returns the signed payment.captured webhook. */
  pay(orderId: string, amount?: number): { payment: Payment; webhook: SignedWebhook };
  /** A failed attempt on an order; returns the signed payment.failed webhook. */
  fail(orderId: string): SignedWebhook;
  payLink(linkId: string): { payment: Payment; webhook: SignedWebhook };
  refundProcessed(refundId: string): SignedWebhook;
  checkoutSignature(orderId: string, paymentId: string): string;
  close(): Promise<void>;
};
export type SignedWebhook = { body: string; signature: string; eventId: string };

export type FakeOptions = {
  keyId?: string; keySecret?: string; webhookSecret?: string; port?: number;
  /** End-to-end runs: POST /__test/pay {orderId} pays the order, delivers the signed webhook to this URL, and returns what Checkout's handler gets. */
  webhookUrl?: string;
};

export async function startFakeRazorpay(opts: FakeOptions = {}): Promise<FakeRazorpay> {
  const keyId = opts.keyId ?? "rzp_test_fake0000000001";
  const keySecret = opts.keySecret ?? randomBytes(12).toString("hex");
  const webhookSecret = opts.webhookSecret ?? randomBytes(12).toString("hex");
  const orders = new Map<string, Order>();
  const payments = new Map<string, Payment>();
  const links = new Map<string, Link>();
  const refunds = new Map<string, Refund>();
  const refundByKey = new Map<string, Refund>();
  const calls: string[] = [];

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const read = (req: IncomingMessage) => new Promise<string>((ok) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => ok(b)); });

  const server: Server = createServer(async (req, res) => {
    if (opts.webhookUrl && req.method === "POST" && req.url === "/__test/pay") {
      const { orderId } = JSON.parse((await read(req)) || "{}") as { orderId: string };
      const o = orders.get(orderId);
      if (!o) return json(res, 404, { error: { description: "no such order" } });
      const { payment, webhook } = fake.pay(orderId);
      const delivered = await fetch(opts.webhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": webhook.signature, "x-razorpay-event-id": webhook.eventId }, body: webhook.body });
      return json(res, 200, { razorpay_payment_id: payment.id, razorpay_order_id: orderId, razorpay_signature: hmacHex(keySecret, `${orderId}|${payment.id}`), webhookStatus: delivered.status });
    }
    const expected = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    if (req.headers.authorization !== expected) return json(res, 401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
    const url = new URL(req.url ?? "/", "http://x");
    const body = req.method === "POST" ? JSON.parse((await read(req)) || "{}") : null;
    calls.push(`${req.method} ${url.pathname}`);
    let m: RegExpMatchArray | null;
    if (req.method === "POST" && url.pathname === "/v1/orders") {
      if (!Number.isInteger(body.amount) || body.amount < 100) return json(res, 400, { error: { description: "Order amount less than minimum amount allowed" } });
      const o: Order = { id: rid("order"), amount: body.amount, currency: body.currency, status: "created", receipt: body.receipt ?? null, notes: body.notes };
      orders.set(o.id, o);
      return json(res, 200, { entity: "order", ...o });
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/v1\/orders\/([^/]+)\/payments$/))) {
      return json(res, 200, { entity: "collection", items: [...payments.values()].filter((p) => p.order_id === m![1]) });
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/v1\/payment_links\/([^/]+)$/))) {
      const l = links.get(m[1]);
      if (!l) return json(res, 400, { error: { description: "The id provided does not exist" } });
      const paid = l.order_id ? [...payments.values()].filter((p) => p.order_id === l.order_id).map((p) => ({ payment_id: p.id, amount: p.amount, status: p.status, created_at: p.created_at })) : [];
      return json(res, 200, { ...l, payments: paid });
    }
    if (req.method === "POST" && url.pathname === "/v1/payment_links") {
      if ([...links.values()].some((l) => l.reference_id && l.reference_id === body.reference_id)) {
        return json(res, 400, { error: { description: "payment link with given reference_id: notes already exists" } });
      }
      const l: Link = { id: rid("plink"), short_url: `https://rzp.io/i/${randomBytes(4).toString("hex")}`, status: "created", amount: body.amount, reference_id: body.reference_id ?? null, order_id: null };
      links.set(l.id, l);
      return json(res, 200, l);
    }
    if (req.method === "POST" && (m = url.pathname.match(/^\/v1\/payments\/([^/]+)\/refund$/))) {
      const key = String(req.headers["x-refund-idempotency"] ?? "");
      if (key && refundByKey.has(key)) return json(res, 200, refundByKey.get(key));
      const p = payments.get(m[1]);
      if (!p) return json(res, 400, { error: { description: "The id provided does not exist" } });
      const done = [...refunds.values()].filter((r) => r.payment_id === p.id).reduce((s, r) => s + r.amount, 0);
      if (body.amount > p.amount - done) return json(res, 400, { error: { description: "The refund amount provided is greater than amount captured" } });
      const r: Refund = { id: rid("rfnd"), payment_id: p.id, amount: body.amount, status: "pending", notes: body.notes };
      refunds.set(r.id, r);
      if (key) refundByKey.set(key, r);
      return json(res, 200, r);
    }
    json(res, 404, { error: { description: `no fake for ${req.method} ${url.pathname}` } });
  });
  await new Promise<void>((ok) => server.listen(opts.port ?? 0, "127.0.0.1", ok));
  const addr = server.address() as { port: number };
  const url = `http://127.0.0.1:${addr.port}/v1`;

  const sign = (evt: unknown): SignedWebhook => {
    const body = JSON.stringify(evt);
    return { body, signature: hmacHex(webhookSecret, body), eventId: rid("evt") };
  };
  const capture = (orderId: string, amount: number): Payment => {
    const p: Payment = { id: rid("pay"), order_id: orderId, amount, currency: "INR", status: "captured", method: "upi", created_at: Math.floor(Date.now() / 1000) };
    payments.set(p.id, p);
    return p;
  };

  const fake: FakeRazorpay = {
    url, keyId, keySecret, webhookSecret, orders, links, refunds, calls,
    gateway: razorpayGateway({ keyId, keySecret, apiBase: url }),
    pay(orderId, amount) {
      const o = orders.get(orderId);
      if (!o) throw new Error(`no order ${orderId}`);
      const p = capture(orderId, amount ?? o.amount);
      o.status = "paid";
      return { payment: p, webhook: sign({ entity: "event", event: "payment.captured", contains: ["payment"], payload: { payment: { entity: p } }, created_at: p.created_at }) };
    },
    fail(orderId) {
      const o = orders.get(orderId)!;
      const p = { id: rid("pay"), order_id: orderId, amount: o.amount, currency: "INR", status: "failed", method: "card", created_at: Math.floor(Date.now() / 1000), error_code: "BAD_REQUEST_ERROR" };
      return sign({ entity: "event", event: "payment.failed", contains: ["payment"], payload: { payment: { entity: p } } });
    },
    payLink(linkId) {
      const l = links.get(linkId);
      if (!l) throw new Error(`no link ${linkId}`);
      const orderId = rid("order");
      const p = capture(orderId, l.amount);
      l.status = "paid";
      l.order_id = orderId;
      return { payment: p, webhook: sign({ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"], payload: { payment_link: { entity: l }, payment: { entity: p }, order: { entity: { id: orderId, amount: l.amount, amount_paid: l.amount } } } }) };
    },
    refundProcessed(refundId) {
      const r = refunds.get(refundId);
      if (!r) throw new Error(`no refund ${refundId}`);
      r.status = "processed";
      return sign({ entity: "event", event: "refund.processed", contains: ["refund", "payment"], payload: { refund: { entity: r } } });
    },
    checkoutSignature: (orderId, paymentId) => hmacHex(keySecret, `${orderId}|${paymentId}`),
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
  return fake;
}
