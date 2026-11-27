/**
 * Go-live setup (tools/setup-production.ts) on its own empty database: everything the app needs
 * to run, the Owner invited, and nothing made up (no demo guests, bookings, money or reviews).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrisma } from "@/lib/db/client";
import { runSeed } from "../../prisma/seed";
import type { AuthProvisioner } from "@/server/auth/provisioner";

const url = (process.env.TEST_DATABASE_URL ?? "").replace(/\/[^/]+$/, "/ff_setup_test");
let prisma: ReturnType<typeof createPrisma>;
const invited: { email: string; redirectTo: string }[] = [];
const provisioner = { kind: "offline", createStaffUser: async () => { throw new Error("no passwords in production"); }, inviteStaffUser: async (i: { email: string; redirectTo: string }) => { invited.push(i); return crypto.randomUUID(); } } as unknown as AuthProvisioner;

beforeAll(async () => {
  const admin = new Client({ connectionString: url.replace(/\/[^/]+$/, "/postgres") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "ff_setup_test" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "ff_setup_test"`);
  await admin.end();
  const db = new Client({ connectionString: url });
  await db.connect();
  const dir = path.resolve(__dirname, "../../prisma/migrations");
  for (const d of readdirSync(dir).filter((x) => /^\d+_/.test(x)).sort()) await db.query(readFileSync(path.join(dir, d, "migration.sql"), "utf8"));
  await db.end();
  prisma = createPrisma(url);
  await runSeed(prisma, { provisioner, log: () => {}, production: { ownerEmail: "Owner@FarmFete.in", ownerName: "The Owner", siteUrl: "https://farmfete.in/" } });
}, 180_000);
afterAll(async () => { await prisma?.$disconnect(); });

describe("go-live setup", () => {
  it("invites only the Owner, by email", async () => {
    expect(invited).toEqual([{ email: "owner@farmfete.in", name: "The Owner", redirectTo: "https://farmfete.in/auth/confirm?next=/invite/set-password" }]);
    const m = await prisma.membership.findMany({ select: { role: { select: { baseRole: true } }, user: { select: { email: true } } } });
    expect(m).toEqual([{ role: { baseRole: "OWNER_ADMIN" }, user: { email: "owner@farmfete.in" } }]);
    expect(await prisma.role.count()).toBe(4); // the team's roles exist for the Owner's invitations
  });
  it("sets up the property, homes, chart, plans and website", async () => {
    expect(await prisma.unit.count()).toBe(4);
    expect(await prisma.ledgerAccount.count({ where: { systemKey: "opening_equity" } })).toBe(1);
    expect(await prisma.mealPlanDef.count()).toBeGreaterThan(0);
    expect(await prisma.page.count()).toBeGreaterThan(0);
    expect(await prisma.guestInfo.findFirst({ select: { caretakerName: true } })).toEqual({ caretakerName: null });
  });
  it("makes up nothing: no guests, bookings, money, enquiries, reviews or visits", async () => {
    const counts = [
      await prisma.contact.count(), await prisma.booking.count(), await prisma.receipt.count(), await prisma.journalEntry.count(),
      await prisma.enquiry.count(), await prisma.review.count(), await prisma.expense.count(), await prisma.siteVisit.count(), await prisma.inventoryBlock.count(),
    ];
    expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
