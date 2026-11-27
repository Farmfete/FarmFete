#!/usr/bin/env node
/**
 * Composes SQL migrations from prisma/sql/<migration>/ so hand-written SQL ships through
 * `prisma migrate deploy` like any other migration.
 *
 *   prisma/sql/<migration>/*.sql        sources, applied in filename order
 *   prisma/sql/<migration>/FROZEN       already released: never rewritten (checksums must not change)
 *   prisma/sql/rls.generated.sql        current GRANTs + RLS policies (idempotent), appended to the
 *                                       LATEST migration so every release re-applies the full set
 *
 * Usage: node tools/compose-sql-migration.mjs [--check]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const sqlRoot = path.join(root, "prisma/sql");
const check = process.argv.includes("--check");
const dirs = readdirSync(sqlRoot).filter((d) => /^\d{14}_/.test(d) && statSync(path.join(sqlRoot, d)).isDirectory()).sort();
const latest = dirs.at(-1);
let stale = false;

for (const dir of dirs) {
  const src = path.join(sqlRoot, dir);
  const target = path.join(root, "prisma/migrations", dir, "migration.sql");
  if (existsSync(path.join(src, "FROZEN"))) continue;
  const files = readdirSync(src).filter((f) => f.endsWith(".sql")).sort().map((f) => `prisma/sql/${dir}/${f}`);
  if (dir === latest) files.push("prisma/sql/rls.generated.sql");
  const body = files.map((f) => `-- >>> ${f}\n${readFileSync(path.join(root, f), "utf8").trim()}\n`).join("\n");
  const out = `-- COMPOSED by tools/compose-sql-migration.mjs from prisma/sql/${dir}/. Edit the sources.\n\n${body}`;
  if (check) {
    if (!existsSync(target) || readFileSync(target, "utf8") !== out) {
      console.error(`${dir}: migration is stale; run \`npm run db:rls\``);
      stale = true;
    }
  } else {
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, out);
    console.log(`wrote prisma/migrations/${dir}/migration.sql`);
  }
}
if (check) {
  if (stale) process.exit(1);
  console.log("composed migrations are up to date");
}
