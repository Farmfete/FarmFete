/** A fresh e2e database from the real migrations and seed, and an empty email outbox. */
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { createPrisma } from "../../src/lib/db/client";
import { offlineProvisioner } from "../../src/server/auth/provisioner";
import { runSeed } from "../../prisma/seed";
import { E2E } from "./env";

async function main() {
  const url = E2E.databaseUrl;
  const admin = new Client({ connectionString: url.replace(/\/[^/]+$/, "/postgres") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "ff_e2e_test" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "ff_e2e_test"`);
  await admin.end();
  const db = new Client({ connectionString: url });
  await db.connect();
  const dir = path.resolve(__dirname, "../../prisma/migrations");
  for (const d of readdirSync(dir).filter((x) => /^\d+_/.test(x)).sort()) await db.query(readFileSync(path.join(dir, d, "migration.sql"), "utf8"));
  await db.end();
  const prisma = createPrisma(url);
  await runSeed(prisma, { provisioner: offlineProvisioner(), log: () => {} });
  // review request the same day the guest leaves (the journey checks out on its own check-in day)
  const p = await prisma.property.findFirstOrThrow({ select: { id: true, organizationId: true } });
  await prisma.guestInfo.upsert({ where: { propertyId: p.id }, create: { organizationId: p.organizationId, propertyId: p.id, reviewRequestDelayDays: 0 }, update: { reviewRequestDelayDays: 0 } });
  await prisma.$disconnect();
  rmSync(E2E.outbox, { recursive: true, force: true });
  console.log("[e2e] database ready");
}
main().catch((e) => { console.error(e); process.exit(1); });
