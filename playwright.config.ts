import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";
import { BASE_URL, PORT, SERVER_LOG, testDatabaseUrl } from "./e2e/env";

// End-to-end tests run against the BUILT app: run `npm run build` first.
// Demo login is OFF in production, so the tests sign their own session cookie with a random AUTH_SECRET.
// The config is loaded again in each worker; workers inherit the variable, so all see the same secret.
process.env.E2E_AUTH_SECRET ??= randomBytes(36).toString("base64");

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  workers: 1, // one database
  retries: 0, // a test that fails sometimes has found something: do not hide it
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    channel: "chrome", // the installed Chrome: nothing to download
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    // The server's output goes to a file, and global-teardown.ts fails the run when it holds an error.
    command: `npx next start -p ${PORT} > ${SERVER_LOG} 2>&1`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false, // never test against a server that someone else started
    env: {
      DATABASE_URL: testDatabaseUrl(),
      STORAGE_DIR: ".data/e2e-uploads",
      // Empty strings win over .env.local (Next does not overwrite variables that are already set).
      ENABLE_DEMO_LOGIN: "",
      AUTH_GOOGLE_ID: "",
      AUTH_GOOGLE_SECRET: "",
      AUTH_SECRET: process.env.E2E_AUTH_SECRET,
      AUTH_URL: BASE_URL,
    },
  },
});
