import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { createPrisma } from "../../src/lib/db/client";
import { offlineProvisioner } from "../../src/server/auth/provisioner";
import { runSeed, type SeedResult } from "../../prisma/seed";
import { generate } from "../../tools/load/synthetic";

declare module "vitest" {
  export interface ProvidedContext {
    seed: SeedResult;
    volume: Record<string, number>;
  }
}

/** Real migrations + real seed + five years of synthetic history (tools/load/synthetic.ts). */
export default async function setup(project: TestProject) {
  const url = process.env.LOAD_DATABASE_URL ?? (process.env.TEST_DATABASE_URL ?? "").replace(/ff_test$/, "ff_load_test");
  const name = new URL(url).pathname.slice(1);
  if (!/load/.test(name)) throw new Error(`refusing to reset "${name}"`);
  process.env.DATABASE_URL = url;
  const admin = new Client({ connectionString: url.replace(/\/[^/]+$/, "/postgres") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  const db = new Client({ connectionString: url });
  await db.connect();
  const migDir = path.resolve(__dirname, "../../prisma/migrations");
  for (const dir of readdirSync(migDir).filter((d) => /^\d+_/.test(d)).sort()) await db.query(readFileSync(path.join(migDir, dir, "migration.sql"), "utf8"));
  await db.end();
  const prisma = createPrisma(url);
  const seed = await runSeed(prisma, { provisioner: offlineProvisioner(), log: () => {} });
  await prisma.$disconnect();
  const r = await generate(url, { years: Number(process.env.LOAD_YEARS ?? 5), log: (s) => console.log(`[synthetic] ${s}`) });
  project.provide("seed", seed);
  project.provide("volume", r.counts);
}
