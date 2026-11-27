/**
 * Every page, route handler and server action must go through the guard (or be explicitly
 * marked as a public/auth/shell file with a reason). This keeps "one server-side guard used
 * by every route and action" true as the app grows.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP = path.resolve(__dirname, "../../src/app");
const SERVER = path.resolve(__dirname, "../../src/server");
const JOBS = path.resolve(__dirname, "../../src/jobs");
const COMPONENTS = path.resolve(__dirname, "../../src/components");
const SEED = path.resolve(__dirname, "../../prisma/seed");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const GUARDED = /\b(guardPage|guardAction|guardRoute|guard|publicData)\(|\.(page|action|route|as)\(/;
/**
 * public-static: no data · auth-flow: sign-in steps · shell: layouts whose pages guard themselves ·
 * public-system: public endpoints that run as the system on purpose (availability, checkout hold,
 * iCal feeds), each exposing only what a stranger may see · machine: cron, secret-authenticated.
 */
const MARKER = /\/\/ access: (public-static|public-anon|auth-flow|shell|public-system|machine)\b/;

describe("guard coverage", () => {
  const files = walk(APP).filter((f) => /(page|route|layout)\.tsx?$/.test(f) || /^\s*["']use server["']/m.test(readFileSync(f, "utf8")));

  /** Shared page bodies (src/components/**) count when the page renders them. */
  const viaComponent = (src: string) =>
    [...src.matchAll(/from "@\/components\/([^"]+)"/g)].some(([, mod]) => {
      const file = [".tsx", ".ts"].map((ext) => path.join(COMPONENTS, mod + ext)).find((f) => existsSync(f));
      return file ? GUARDED.test(readFileSync(file, "utf8")) : false;
    });

  it.each(files.map((f) => [path.relative(APP, f)]))("%s is guarded or explicitly marked", (rel) => {
    const src = readFileSync(path.join(APP, rel), "utf8");
    expect(GUARDED.test(src) || MARKER.test(src) || viaComponent(src), `${rel}: call guard*/an op, or add "// access: <marker>" with a reason`).toBe(true);
  });

  it("server operations declare their access rule with defineOp", () => {
    // Not ops: identity plumbing, and the availability engine / iCal / storage libraries that
    // ops call with their already-guarded transaction.
    const LIBRARIES = /^(auth|guests)\/|^availability\/(engine|ical-sync)\.ts$|^pricing\/(config|quote)\.ts$|^storage\/|^property\/errors\.ts$|^payments\/(gateway|ledger|settle|refunds)\.ts$|^notify\/(bus|channels|deliver|plan|vars)\.ts$|^bookings\/(changes-core|invoice-pdf)\.ts$|^tasks\/booking-tasks\.ts$|^crm\/stats\.ts$|^reviews\/core\.ts$|^books\/(accounts-db|post|system)\.ts$|^insights\/metrics\.ts$|^imports\/(commit|kinds|read)\.ts$|^backup\/weekly\.ts$|^sms\/msg91\.ts$/;
    const ops = walk(SERVER).filter((f) => f.endsWith(".ts") && !LIBRARIES.test(path.relative(SERVER, f)));
    for (const f of ops) {
      const src = readFileSync(f, "utf8");
      expect(/defineOp\(/.test(src) || /^\/\/ access: public-(system|anon)\b/m.test(src), `${path.relative(SERVER, f)} must use defineOp()`).toBe(true);
    }
  });

  it("only the books' posting library switches to the system role inside a transaction", () => {
    const users = walk(path.resolve(__dirname, "../../src")).filter((f) => /\.tsx?$/.test(f) && /RESET ROLE/.test(readFileSync(f, "utf8")));
    expect(users.map((f) => path.relative(SERVER, f))).toEqual(["books/system.ts"]);
    const callers = walk(path.resolve(__dirname, "../../src")).filter((f) => /from "(\.\/system|@\/server\/books\/system)"/.test(readFileSync(f, "utf8")));
    for (const f of callers) expect(path.relative(SERVER, f), "asSystem is for the posting library only").toMatch(/^books\/(post|accounts-db)\.ts$/);
  });

  it("operations never run parallel queries on their single transaction connection", () => {
    for (const f of walk(SERVER).filter((x) => x.endsWith(".ts"))) {
      expect(/Promise\.all\(/.test(readFileSync(f, "utf8")), `${path.relative(SERVER, f)}: run queries sequentially inside an op`).toBe(false);
    }
  });

  it("no app code queries the database outside the guard", () => {
    const offenders = [...walk(APP), ...walk(SERVER), ...walk(JOBS)]
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /systemPrisma\(\)/.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(path.resolve(__dirname, "../.."), f));
    // Allowed: identity resolution before a role is known, invite acceptance, the public
    // availability/checkout entry points, OTA calendar feeds and background jobs.
    expect(offenders.sort()).toEqual([
      "src/app/actions/auth.ts",
      "src/app/api/health/route.ts",
      "src/app/api/ical/[file]/route.ts",
      "src/jobs/availability.ts",
      "src/jobs/books.ts",
      "src/jobs/notifications.ts",
      "src/jobs/owner-report.ts",
      "src/jobs/payments.ts",
      "src/jobs/weekly-export.ts",
      "src/server/auth/accept-invite.ts",
      "src/server/availability/public.ts",
      "src/server/bookings/backoffice-money.ts",
      "src/server/caretaker/desk.ts",
      "src/server/caretaker/money.ts",
      "src/server/caretaker/rooms.ts",
      "src/server/crm/capture.ts",
      "src/server/guest/self-service.ts",
      "src/server/imports/commit.ts",
      "src/server/kitchen/panel.ts",
      "src/server/notify/staff-alerts.ts",
      "src/server/notify/webhooks.ts",
      "src/server/payments/checkout.ts",
      "src/server/payments/webhook.ts",
      "src/server/privacy/requests.ts",
      "src/server/reviews/public.ts",
      "src/server/security/rate-limit.ts",
      "src/server/site/enquiry.ts",
      "src/server/site/visits.ts",
      "src/server/staff/offline.ts",
      "src/server/staff/sops.ts",
    ]);
  });

  it("only the availability engine writes inventory claims", () => {
    const WRITE = /\.resourceClaim\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\(/;
    const offenders = [...walk(APP), ...walk(SERVER), ...walk(JOBS), ...walk(SEED)]
      .filter((f) => /\.(ts|tsx)$/.test(f) && WRITE.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(path.resolve(__dirname, "../.."), f));
    expect(offenders).toEqual(["src/server/availability/engine.ts"]);
  });
});
