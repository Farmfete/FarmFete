import "dotenv/config";
import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.LOAD_DATABASE_URL ?? (process.env.TEST_DATABASE_URL ?? "").replace(/ff_test$/, "ff_load_test");

/** npm run test:load — five years of data, timed queries, written to docs/PERFORMANCE.md. */
export default defineConfig({
  resolve: { tsconfigPaths: true, alias: { "server-only": path.resolve(here, "tests/support/server-only-stub.ts") } },
  test: {
    include: ["tests/load/**/*.test.ts"], environment: "node", globalSetup: ["tests/load/setup.ts"],
    env: { DATABASE_URL: url }, fileParallelism: false, testTimeout: 600_000, hookTimeout: 900_000,
  },
});
