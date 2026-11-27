/**
 * The whole stay, end to end, in a real browser against a production build:
 *
 *   website search → pay the advance (Razorpay) → confirmation email → kitchen sees the meals →
 *   caretaker collects the balance (manager verifies it) and checks the guest in → check-out →
 *   review request email → guest reviews → review appears in the panel → revenue in the P&L.
 *
 * Razorpay is the fake on :3299 (same API, real HMAC-signed webhook delivered to the app);
 * Checkout's browser script is swapped for a stand-in that "pays" through it. Emails are read
 * from the outbox folder; scheduled jobs are triggered through /api/cron with CRON_SECRET.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { E2E } from "./env";

test.describe.configure({ mode: "serial" });

const GUEST = { name: "Ira Journey", phone: "98765 43210", email: "ira.journey@example.com" };
const STAFF_PASSWORD = E2E.password;

/** Razorpay Checkout stand-in: open() pays through the fake gateway and calls the handler with a correctly signed response. */
const FAKE_CHECKOUT_JS = `
window.Razorpay = function (o) {
  this.on = function () {};
  this.open = async function () {
    const r = await fetch("https://api.razorpay.com/__e2e/pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId: o.order_id }) }).then((x) => x.json());
    o.handler(r);
  };
};`;

async function fakeRazorpay(page: Page) {
  await page.route("https://checkout.razorpay.com/v1/checkout.js", (r) => r.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_CHECKOUT_JS }));
  await page.route("https://api.razorpay.com/__e2e/pay", async (r) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const res = await fetch(`http://127.0.0.1:${E2E.fakePort}/__test/pay`, { method: "POST", headers: { "content-type": "application/json" }, body: r.request().postData() ?? "{}" });
    await r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: await res.text() });
  });
}

type Mail = { to: string; subject: string; text: string; html: string };
function outbox(): Mail[] {
  if (!existsSync(E2E.outbox)) return [];
  return readdirSync(E2E.outbox).sort().map((f) => JSON.parse(readFileSync(path.join(E2E.outbox, f), "utf8")) as Mail);
}
async function mailTo(to: string, subject: RegExp) {
  let found: Mail | undefined;
  await expect.poll(() => (found = outbox().find((m) => m.to === to && subject.test(m.subject))), { timeout: 20_000, message: `email to ${to} matching ${subject}` }).toBeTruthy();
  return found!;
}

async function cron(request: APIRequestContext, job: string) {
  const r = await request.get(`/api/cron/${job}`, { headers: { authorization: `Bearer ${E2E.cronSecret}` } });
  expect(r.status(), `cron ${job}`).toBe(200);
  return (await r.json()).result;
}

async function staff(browser: Browser, email: string) {
  const ctx = await browser.newContext({ baseURL: E2E.appUrl });
  await ctx.addCookies([{ name: "ff_lang", value: "en", url: E2E.appUrl }]); // caretaker and kitchen default to Hindi
  const page = await ctx.newPage();
  await page.goto("/login", { waitUntil: "networkidle" }); // typed before hydration would be wiped
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(STAFF_PASSWORD);
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}

const rupees = (s: string) => Number(s.replace(/[₹,\s]/g, ""));
async function stayRevenueThisMonth(owner: Page) {
  await owner.goto("/admin/books");
  const row = owner.getByRole("row", { name: /Room \/ stay revenue/ }).first();
  await expect(row).toBeVisible();
  return rupees((await row.getByRole("cell").nth(1).innerText()).trim());
}

test("a stay from the website to the books", async ({ page, browser, request }) => {
  let code = "";
  let owner: Page;
  let revenueBefore = 0;

  await test.step("owner notes this month's stay revenue", async () => {
    owner = await staff(browser, "owner@farmfete.test");
    revenueBefore = await stayRevenueThisMonth(owner);
  });

  await test.step("guest searches the website and picks a home for tonight", async () => {
    await fakeRazorpay(page);
    await page.goto("/", { waitUntil: "networkidle" });
    const nights = page.locator("#nights button", { hasText: "homes available" });
    await nights.nth(0).click(); // tonight
    await nights.nth(1).click(); // and tomorrow night
    await page.locator("#nights a", { hasText: "these dates" }).first().click();
    await expect(page).toHaveURL(/\/book\?/);
    await expect(page.getByRole("heading", { name: "Book your stay" })).toBeVisible();
  });

  await test.step("checkout: home, meals, details with OTP, then pay the advance", async () => {
    const home = page.getByRole("button", { name: /Papa's Villa.*incl\. GST|The Vanity.*incl\. GST/ }).first();
    await home.click();
    await page.getByText("Breakfast + dinner").click();
    await page.getByRole("button", { name: "Continue" }).last().click();
    await page.getByLabel("Full name").fill(GUEST.name);
    await page.getByLabel("Mobile number").fill(GUEST.phone);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByLabel("6-digit code sent by SMS").fill(E2E.otp);
    await page.getByRole("button", { name: "Verify" }).click();
    await page.getByLabel("Email").fill(GUEST.email);
    await page.getByLabel(/I accept the house rules/).check();
    await page.getByRole("button", { name: "Continue to payment" }).last().click();
    await page.getByText(/Pay \d+% now/).click();
    await page.getByRole("button", { name: /securely/ }).last().click();
    await page.waitForURL(/\/book\/done\?code=/);
    code = new URL(page.url()).searchParams.get("code")!;
    await expect(page.getByText(`Booking ${code} is confirmed`)).toBeVisible();
  });

  await test.step("the confirmation email arrives", async () => {
    const mail = await mailTo(GUEST.email, new RegExp(`You're booked: .*\\(${code}\\)`));
    expect(mail.text).toContain("Breakfast + dinner");
    expect(mail.text).not.toMatch(/&#39;|&amp;/); // plain text, not HTML entities
    await mailTo(GUEST.email, /^Receipt .* received$/);
  });

  await test.step("the kitchen sees tonight's dinner for the booking", async () => {
    const kitchen = await staff(browser, "kitchen@farmfete.test");
    await kitchen.goto("/staff/kitchen");
    await expect(kitchen.getByText(`New booking ${code}`)).toBeVisible();
    await expect(kitchen.getByText(new RegExp(`${code} · ${GUEST.name}`)).first()).toBeVisible();
    await expect(kitchen.getByText("Dinner").first()).toBeVisible();
    await kitchen.context().close();
  });

  await test.step("caretaker checks IDs, collects the balance in cash and checks the guest in", async () => {
    const caretaker = await staff(browser, "caretaker@farmfete.test");
    await caretaker.goto("/staff/caretaker");
    await expect(caretaker.getByText(GUEST.name)).toBeVisible();
    await caretaker.goto(`/staff/caretaker/${code}/checkin`);
    const due = rupees((await caretaker.getByText(/^Stay balance: /).innerText()).replace("Stay balance:", ""));
    expect(due).toBeGreaterThan(0);
    await caretaker.getByRole("button", { name: "I have seen these IDs" }).click();
    await caretaker.getByLabel("💵 Cash").check();
    await caretaker.getByLabel("Amount (₹)").fill(String(due));
    await caretaker.getByRole("button", { name: "Record payment" }).click();
    await expect(caretaker.getByText(/waiting for check|Recorded/).first()).toBeVisible();
    await caretaker.getByRole("button", { name: /Guest is checked in/ }).click();
    await caretaker.waitForURL(/done=/);
    await caretaker.context().close();
  });

  await test.step("the manager verifies the cash (never the person who took it)", async () => {
    const manager = await staff(browser, "manager@farmfete.test");
    await manager.goto("/manager/payments");
    const item = manager.locator("li, article, div").filter({ hasText: code }).filter({ has: manager.getByRole("button", { name: "Verify" }) }).last();
    await item.getByRole("button", { name: "Verify" }).click();
    await expect(manager.getByText(code)).toHaveCount(0);
    await manager.context().close();
  });

  await test.step("caretaker inspects the home and checks the guest out", async () => {
    const caretaker = await staff(browser, "caretaker@farmfete.test");
    await caretaker.goto(`/staff/caretaker/${code}/checkout`);
    await expect(caretaker.getByText("Fully paid")).toBeVisible();
    for (const item of ["keys", "linen", "furniture", "electricals", "bathroom", "kitchenware", "left-items", "pool-garden"]) {
      await caretaker.locator(`label:has(input[name='item:${item}'][value='ok'])`).click();
    }
    await caretaker.getByRole("button", { name: "Save inspection" }).click();
    await caretaker.getByRole("button", { name: /Guest has checked out/ }).click();
    await caretaker.waitForURL(/done=/);
    await caretaker.context().close();
  });

  let reviewLink = "";
  await test.step("the review request goes out after check-out", async () => {
    const journey = await cron(request, "guest-journey");
    expect(journey.thanks).toBeGreaterThanOrEqual(1);
    await cron(request, "notify-dispatch");
    await cron(request, "notify-send");
    const mail = await mailTo(GUEST.email, /Thank you for staying/);
    reviewLink = mail.text.match(/https?:\/\/\S+\/review\/\S+/)![0];
  });

  await test.step("the guest leaves a review", async () => {
    await page.goto(reviewLink);
    await expect(page.getByRole("heading", { name: /How was your stay, Ira\?/ })).toBeVisible();
    await page.getByRole("radiogroup", { name: "Overall rating" }).getByRole("radio", { name: "5 of 5" }).click();
    await page.getByRole("radio", { name: "10", exact: true }).click();
    await page.getByLabel("Tell us about it").fill("Lovely villa, the dinner was the highlight. (e2e)");
    await page.getByRole("button", { name: "Send review" }).click();
    await expect(page.getByText(/thank/i).first()).toBeVisible();
  });

  await test.step("the review appears in the panel", async () => {
    const manager = await staff(browser, "manager@farmfete.test");
    await manager.goto("/manager/reviews");
    await expect(manager.getByText("Lovely villa, the dinner was the highlight. (e2e)")).toBeVisible();
    await manager.context().close();
  });

  await test.step("the stay's revenue is in this month's P&L, and the dashboard opens", async () => {
    const after = await stayRevenueThisMonth(owner);
    expect(after).toBeGreaterThan(revenueBefore);
    await owner.goto("/admin");
    await expect(owner.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(owner.getByText(/of home-nights taken/)).toBeVisible();
    await expect(owner.getByText(/Something went wrong|Application error/)).toHaveCount(0);
    await owner.context().close();
  });
});

test("the staff app is installable (manifest, icons, service worker)", async ({ browser }) => {
  const caretaker = await staff(browser, "caretaker@farmfete.test");
  await caretaker.goto("/staff");
  await caretaker.waitForFunction(() => navigator.serviceWorker?.controller !== null || navigator.serviceWorker?.getRegistration().then((r) => !!r?.active), null, { timeout: 20_000 }).catch(() => {});
  const cdp = await caretaker.context().newCDPSession(caretaker);
  let errors: { errorId: string }[] = [];
  await expect.poll(async () => {
    errors = (await cdp.send("Page.getInstallabilityErrors")).installabilityErrors;
    return errors.map((e) => e.errorId).filter((id) => id !== "in-incognito"); // every Playwright context is "incognito"
  }, { timeout: 30_000 }).toEqual([]);
  const manifest = await cdp.send("Page.getAppManifest");
  expect(manifest.url).toMatch(/manifest\.webmanifest$/);
  // offline: today's work (saved on the phone while online) still opens with no signal
  await caretaker.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("ff")), null, { timeout: 20_000 });
  await caretaker.waitForFunction(async () => (await navigator.serviceWorker.getRegistration("/staff"))?.active?.state === "activated", null, { timeout: 20_000 });
  await caretaker.context().setOffline(true);
  await caretaker.goto("/staff/caretaker").catch(() => {});
  await expect(caretaker.getByText(/offline|No signal|saved on this phone/i).first()).toBeVisible();
  await expect(caretaker.getByText(/Ira Journey|Varun Mehta|Isha Gupta/).first()).toBeVisible(); // the saved arrivals / in-house list
  await caretaker.context().setOffline(false);
  await caretaker.context().close();
});
