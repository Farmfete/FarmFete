import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { createPrisma } from "../../src/lib/db/client";
import { offlineProvisioner } from "../../src/server/auth/provisioner";
import { runSeed, type SeedResult } from "../../prisma/seed";

declare module "vitest" {
  export interface ProvidedContext {
    seed: SeedResult;
  }
}

/**
 * Builds a fresh test database from the real migrations and the real seed, so the
 * integration tests exercise exactly what production runs (RLS, grants, constraints).
 */
export default async function setup(project: TestProject) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
  const dbName = new URL(url).pathname.slice(1);
  if (!/test/i.test(dbName)) throw new Error(`refusing to reset "${dbName}": test database names must contain "test"`);

  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  const db = new Client({ connectionString: url });
  await db.connect();
  const migDir = path.resolve(__dirname, "../../prisma/migrations");
  for (const dir of readdirSync(migDir).filter((d) => /^\d+_/.test(d)).sort()) {
    await db.query(readFileSync(path.join(migDir, dir, "migration.sql"), "utf8"));
  }
  await db.end();

  const prisma = createPrisma(url);
  const seed = await runSeed(prisma, { provisioner: offlineProvisioner(), log: () => {} });
  await prisma.$disconnect();
  project.provide("seed", seed);
}
