/** The fake Razorpay as its own process for the e2e run (Playwright starts it as a web server). */
import { startFakeRazorpay } from "../support/fake-razorpay";
import { E2E } from "./env";

startFakeRazorpay({ keyId: E2E.keyId, keySecret: E2E.keySecret, webhookSecret: E2E.webhookSecret, port: E2E.fakePort, webhookUrl: `${E2E.appUrl}/api/webhooks/razorpay` })
  .then((f) => console.log(`[e2e] fake Razorpay on ${f.url}`));
