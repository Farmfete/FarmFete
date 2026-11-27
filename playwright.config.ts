import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { APP_ENV, E2E } from "./tests/e2e/env";

const CHROME = process.env.CHROME_PATH ?? (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);

/**
 * npm run test:e2e — the whole guest-to-books journey in a real browser against a production
 * build. Set E2E_SKIP_BUILD=1 to reuse the last .next-e2e build.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: E2E.appUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Pixel 7"],
    // a system Chrome when there's one (CI images often have it); otherwise Playwright's own Chromium
    launchOptions: CHROME ? { executablePath: CHROME } : undefined,
  },
  webServer: [
    {
      command: "npx tsx --conditions=react-server tests/e2e/fake-razorpay-server.ts",
      port: E2E.fakePort, reuseExistingServer: false, timeout: 60_000,
    },
    {
      command: `npx tsx tests/e2e/prepare.ts && ${process.env.E2E_SKIP_BUILD ? "true" : "npx next build"} && npx next start -p ${E2E.port}`,
      url: `${E2E.appUrl}/api/health`, reuseExistingServer: false, timeout: 900_000,
      env: { ...APP_ENV, ...(process.env.PATH ? { PATH: process.env.PATH } : {}) },
    },
  ],
});
