#!/usr/bin/env node
/**
 * Offline fallback for `prisma migrate diff`, using Prisma's WASM schema engine.
 *
 * Normal development uses the Prisma CLI (`npm run db:migrate:new`). This tool exists
 * for environments where Prisma's native engine binaries can't be downloaded
 * (binaries.prisma.sh blocked): it produces the same SQL from the schema.
 *
 * Usage:
 *   node tools/migrate-offline.mjs diff-empty prisma/schema.prisma > migration.sql
 *   node tools/migrate-offline.mjs diff old.prisma new.prisma > structural.sql
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve("@prisma/schema-engine-wasm/schema_engine_bg"));

async function loadEngine() {
  const bg = await import(path.join(pkgDir, "schema_engine_bg.js"));
  const bytes = await readFile(path.join(pkgDir, "schema_engine_bg.wasm"));
  const { instance } = await WebAssembly.instantiate(bytes, { "./schema_engine_bg.js": bg });
  bg.__wbg_set_wasm(instance.exports);
  instance.exports.__wbindgen_start?.();
  return bg;
}

const [cmd, a, b] = process.argv.slice(2);
if (!((cmd === "diff-empty" && a) || (cmd === "diff" && a && b))) {
  console.error("usage: node tools/migrate-offline.mjs diff-empty <schema.prisma> | diff <from.prisma> <to.prisma>");
  process.exit(2);
}
const schemaPath = cmd === "diff" ? b : a;

const bg = await loadEngine();
const content = await readFile(schemaPath, "utf8");
// The engine opens a connection on construction, so give it the real pg adapter
// (any reachable scratch database works; nothing is written for a from-empty diff).
const url = process.env.SHADOW_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("set SHADOW_DATABASE_URL (or DATABASE_URL) to a reachable Postgres");
  process.exit(2);
}
const { PrismaPg } = await import("@prisma/adapter-pg");
const { bindMigrationAwareSqlAdapterFactory } = await import("@prisma/driver-adapter-utils");
const adapter = bindMigrationAwareSqlAdapterFactory(new PrismaPg({ connectionString: url }));
const engine = await bg.SchemaEngine.new(
  { datamodels: [[schemaPath, content]] },
  (log) => process.env.DEBUG && console.error(log),
  adapter,
);
const result = await engine.diff({
  from: cmd === "diff" ? { tag: "schemaDatamodel", files: [{ path: a, content: await readFile(a, "utf8") }] } : { tag: "empty" },
  to: { tag: "schemaDatamodel", files: [{ path: schemaPath, content }] },
  script: true,
  exitCode: null,
  filters: { externalTables: [], externalEnums: [] },
});
// The engine prints the script through its log callback in the CLI; the result
// object carries it in `stdout` for the WASM build.
process.stdout.write(result.stdout ?? "");
