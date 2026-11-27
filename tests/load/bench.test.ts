/**
 * The screens staff use most, timed against five years of history. Each is run 7 times (first
 * run warms caches); the median goes into docs/PERFORMANCE.md with the plan's index use, and
 * the test fails over budget. Budgets are for the database work only, on a laptop-class Postgres;
 * Supabase Mumbai + Vercel bom1 add ~5–15 ms per round trip.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, inject, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { loadActor, type StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import { addDays, todayLocal } from "@/lib/format/dates";
import { calendarView } from "@/server/availability/ops";
import { todayBoard } from "@/server/caretaker/today";
import { arrivalsBoard } from "@/server/caretaker/desk";
import { prepSheet } from "@/server/kitchen/panel";
import { ownerDashboard } from "@/server/insights/dashboard";
import { insightReport } from "@/server/insights/reports";
import { reportTable } from "@/server/books/export";
import { accountStatement } from "@/server/books/accounts";
import { bookingsList } from "@/server/bookings/backoffice";
import { clientList } from "@/server/crm/clients";
import { queryBoard } from "@/server/crm/queries";
import { reviewAnalytics } from "@/server/reviews/admin";
import { auditTrail } from "@/server/admin/overview";
import { sendLog } from "@/server/notify/admin";
import { weeklyExport } from "@/server/backup/weekly";

const actor = async (role: "owner" | "manager" | "caretaker" | "kitchen") => (await loadActor(systemPrisma(), inject("seed").staff[role].userId)) as StaffActor;

type Case = { name: string; who: "owner" | "manager" | "caretaker" | "kitchen"; budgetMs: number; run: (a: StaffActor) => Promise<unknown> };
const today = todayLocal();
const fy = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;

const CASES: Case[] = [
  { name: "Calendar, 31 days", who: "manager", budgetMs: 300, run: (a) => calendarView.as(a, { from: today, days: 31 }) },
  { name: "Calendar, 31 days, 3 years ago", who: "manager", budgetMs: 300, run: (a) => calendarView.as(a, { from: addDays(today, -1100), days: 31 }) },
  { name: "Caretaker today board", who: "caretaker", budgetMs: 250, run: (a) => todayBoard.as(a) },
  { name: "Caretaker arrivals (7 days)", who: "caretaker", budgetMs: 250, run: (a) => arrivalsBoard.as(a, 7) },
  { name: "Kitchen prep sheet", who: "kitchen", budgetMs: 200, run: (a) => prepSheet.as(a) },
  { name: "Owner dashboard", who: "owner", budgetMs: 1500, run: (a) => ownerDashboard.as(a) },
  { name: "Bookings list, this month", who: "manager", budgetMs: 300, run: (a) => bookingsList.as(a, { from: today.slice(0, 8) + "01", to: addDays(today, 30) }) },
  { name: "Bookings list, all", who: "manager", budgetMs: 600, run: (a) => bookingsList.as(a, {}) },
  { name: "Clients list", who: "manager", budgetMs: 600, run: (a) => clientList.as(a, { list: "all" }) },
  { name: "Queries board", who: "manager", budgetMs: 500, run: (a) => queryBoard.as(a, {}) },
  { name: "P&L, this FY vs last", who: "owner", budgetMs: 800, run: (a) => reportTable.as(a, "pnl", { kind: "fy", anchor: today, compare: "previous" }) },
  { name: "Trial balance, today", who: "owner", budgetMs: 500, run: (a) => reportTable.as(a, "trial", { asOf: today }) },
  { name: "Cash flow, FY", who: "owner", budgetMs: 800, run: (a) => reportTable.as(a, "cashflow", { kind: "fy", anchor: today }) },
  { name: "Unit profitability, FY", who: "owner", budgetMs: 800, run: (a) => reportTable.as(a, "units", { kind: "fy", anchor: today }) },
  { name: "Ledger: bank account, 5 years", who: "owner", budgetMs: 800, run: async (a) => {
    const acc = await systemPrisma().ledgerAccount.findFirstOrThrow({ where: { organizationId: a.organizationId, subtype: "BANK" }, select: { id: true } });
    return accountStatement.as(a, { accountId: acc.id, from: addDays(today, -5 * 365), to: today });
  } },
  ...(["occupancy", "revenue", "funnel", "dues", "clients"] as const).map((n): Case => ({ name: `Report: ${n}, FY ${fy}-${String(fy + 1).slice(2)}`, who: "owner", budgetMs: 1500, run: (a) => insightReport.as(a, n, { kind: "fy", anchor: today, compare: "previous" }) })),
  { name: "Report: occupancy, 5 years (custom range)", who: "owner", budgetMs: 2500, run: (a) => insightReport.as(a, "occupancy", { from: addDays(today, -5 * 365), to: today, compare: "none" }) },
  { name: "Reviews analytics, 36 months", who: "manager", budgetMs: 500, run: (a) => reviewAnalytics.as(a, 36) },
  { name: "Audit trail (latest 50)", who: "owner", budgetMs: 150, run: (a) => auditTrail.as(a, 50) },
  { name: "Notification send log (page 1)", who: "owner", budgetMs: 300, run: (a) => sendLog.as(a, {}) },
  { name: "Weekly Excel export (all sheets)", who: "owner", budgetMs: 6000, run: (a) => weeklyExport.as(a, today) },
];

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe("performance with five years of data", () => {
  const results: { name: string; ms: number; p95: number; budget: number }[] = [];
  for (const c of CASES) {
    it(c.name, async () => {
      const a = await actor(c.who);
      const times: number[] = [];
      for (let i = 0; i < 7; i++) {
        const t = performance.now();
        await c.run(a);
        if (i > 0) times.push(performance.now() - t);
      }
      const ms = median(times);
      results.push({ name: c.name, ms, p95: Math.max(...times), budget: c.budgetMs });
      expect(ms).toBeLessThan(c.budgetMs);
    });
  }

  it("seq-scans: the hot queries use indexes", async () => {
    const db = systemPrisma();
    const plans: Record<string, string> = {};
    const explain = async (label: string, sql: string) => {
      const rows = await db.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(`EXPLAIN ${sql}`);
      plans[label] = rows.map((r) => r["QUERY PLAN"]).join("\n");
    };
    await explain("arrivals by check-in date", `SELECT id FROM "Booking" WHERE "propertyId" = (SELECT id FROM "Property" LIMIT 1) AND "checkInDate" = CURRENT_DATE`);
    await explain("calendar claims for a month", `SELECT id FROM "ResourceClaim" WHERE "organizationId" = (SELECT id FROM "Organization" LIMIT 1) AND active AND tstzrange("startAt","blockedUntil") && tstzrange(now(), now() + interval '31 days')`);
    await explain("journal by entity and date", `SELECT id FROM "JournalEntry" WHERE "legalEntityId" = (SELECT id FROM "LegalEntity" LIMIT 1) AND "effectiveDate" BETWEEN CURRENT_DATE - 365 AND CURRENT_DATE`);
    await explain("ledger lines of an account", `SELECT id FROM "JournalLine" WHERE "organizationId" = (SELECT id FROM "Organization" LIMIT 1) AND "accountId" = (SELECT id FROM "LedgerAccount" WHERE subtype = 'BANK' LIMIT 1)`);
    await explain("receipts to reconcile", `SELECT id FROM "Receipt" WHERE "organizationId" = (SELECT id FROM "Organization" LIMIT 1) AND status = 'VERIFIED' AND "receivedAt" > now() - interval '7 days'`);
    await explain("audit trail latest", `SELECT id FROM "AuditLog" WHERE "organizationId" = (SELECT id FROM "Organization" LIMIT 1) ORDER BY "createdAt" DESC LIMIT 50`);
    const volume = inject("volume");
    const occ = await db.$queryRawUnsafe<{ pct: number }[]>(`SELECT round(100.0 * sum("checkOutDate" - "checkInDate") / (3 * 5 * 365), 1)::float pct FROM "Booking" b WHERE "checkOutDate" < CURRENT_DATE - 30 AND (SELECT count(*) FROM "BookingUnit" bu WHERE bu."bookingId" = b.id) = 1`);
    const md = [
      "# Performance", "",
      `Generated by \`npm run test:load\` on ${new Date().toISOString().slice(0, 10)}: real migrations, the seed, and five years of synthetic history (\`tools/load/synthetic.ts\`) — every booking, payment, journal entry, meal and enquiry is a copy of one the app itself wrote, placed back in time at ~${occ[0]?.pct ?? "?"}% occupancy of the three homes. Times are the median of 6 warm runs of the real operation (guard + RLS + queries), local Postgres 16; production adds ~5–15 ms per database round trip (Vercel bom1 ↔ Supabase Mumbai).`, "",
      "## Volume", "", "| Table | Rows |", "|---|---:|", ...Object.entries(volume).sort((a, b) => b[1] - a[1]).map(([t, n]) => `| ${t} | ${n.toLocaleString("en-IN")} |`), "",
      "## Timings", "", "| Screen / job | Median | Slowest | Budget |", "|---|---:|---:|---:|",
      ...results.map((r) => `| ${r.name} | ${r.ms.toFixed(0)} ms | ${r.p95.toFixed(0)} ms | ${r.budget} ms |`), "",
      "## Query plans (hot paths)", "",
      ...Object.entries(plans).flatMap(([k, v]) => [`**${k}**`, "", "```", v, "```", ""]),
    ].join("\n");
    writeFileSync(path.resolve(__dirname, "../../docs/PERFORMANCE.md"), md);
    // ResourceClaim is excluded: one row per booked home (~1.7k in five years); a seq scan is the right plan there
    for (const [k, v] of Object.entries(plans)) expect(v, k).not.toMatch(/Seq Scan on "(Booking|JournalEntry|JournalLine|Receipt|AuditLog)"/);
  });
});
