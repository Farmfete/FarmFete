import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { verifyHookSignature, sendOtpSms } = await import("@/server/sms/msg91");

const secretB64 = Buffer.from("super-secret-key-for-tests").toString("base64");
const secret = `v1,whsec_${secretB64}`;
const sign = (id: string, ts: string, body: string) => `v1,${createHmac("sha256", Buffer.from(secretB64, "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`;

describe("Supabase SMS hook signature", () => {
  const body = JSON.stringify({ user: { phone: "919876543210" }, sms: { otp: "123456" } });
  const now = 1_800_000_000;
  it("accepts a valid signature", () => {
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: String(now), signature: sign("msg_1", String(now), body) }, secret, now)).toBe(true);
  });
  it("rejects a tampered body, a wrong secret and an old timestamp", () => {
    const sig = sign("msg_1", String(now), body);
    expect(verifyHookSignature(body.replace("123456", "000000"), { id: "msg_1", timestamp: String(now), signature: sig }, secret, now)).toBe(false);
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: String(now), signature: sig }, `v1,whsec_${Buffer.from("other").toString("base64")}`, now)).toBe(false);
    expect(verifyHookSignature(body, { id: "msg_1", timestamp: String(now), signature: sig }, secret, now + 600)).toBe(false);
    expect(verifyHookSignature(body, { id: null, timestamp: String(now), signature: sig }, secret, now)).toBe(false);
  });
});

describe("MSG91 send", () => {
  it("posts the flow request with the code", async () => {
    process.env.MSG91_AUTH_KEY = "k"; process.env.MSG91_TEMPLATE_ID = "tpl";
    const f = vi.fn(async () => new Response(JSON.stringify({ type: "success" }), { status: 200 }));
    await sendOtpSms("+919876543210", "123456", f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://control.msg91.com/api/v5/flow");
    expect(JSON.parse(init.body as string)).toMatchObject({ template_id: "tpl", recipients: [{ mobiles: "919876543210", otp: "123456" }] });
  });
  it("throws when MSG91 reports an error", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ type: "error", message: "Invalid template" }), { status: 200 }));
    await expect(sendOtpSms("+919876543210", "1", f as unknown as typeof fetch)).rejects.toThrow(/Invalid template/);
  });
});
