import { defineConfig, devices } from "@playwright/test"

import "./tests/support/env"
import { E2E_PORT, E2E_TURNSTILE_FAILS_PORT } from "./e2e/server"
import { E2E_OTP_HMAC_SECRET } from "./e2e/self-confirm-secret"

// Cloudflare's published Turnstile test keys: the site key always passes in
// the browser, and the secrets make siteverify always pass or always fail.
const TURNSTILE_SITE_KEY = "1x00000000000000000000AA"
const TURNSTILE_PASSES = "1x0000000000000000000000000000000AA"
const TURNSTILE_FAILS = "2x0000000000000000000000000000000AA"

// The specs that run against the second server, whose Turnstile secret always
// fails: the public forms' fail-closed path.
const FAILS_SPECS = /\.turnstile-fails\.spec\.ts$/

// The skeleton outline spec (#510), left out when CI sets
// E2E_SKELETON_OUTLINE=0 for a change that cannot move a loading outline.
// scripts/e2e-shards.mjs leaves out the same file when it plans the shards.
const LEFT_OUT = process.env.E2E_SKELETON_OUTLINE === "0" ? [/skeleton-outline\.spec\.ts$/] : []

// A daily email cap no test run reaches: the integration tests and the specs
// all count towards one local day of agent invites (#192).
const INVITE_BUDGET = { EMAIL_DAILY_CAP: "100000", STAFF_INVITE_RESERVE: "20" }

// Likewise for public password-link requests (#194): every run counts towards
// one local hour. The integration tests cover the limits themselves.
const LINK_LIMITS = { PUBLIC_EMAIL_HOURLY_BUDGET: "100000" }

// The fake SMS sender, the local Send SMS hook secret (#503,
// supabase/config.toml: local Auth calls the hook on the e2e port), and the
// self-confirm numbers' local HMAC key, which the self-confirm spec also reads.
const SMS = { SMS_FAKE: "1", SEND_SMS_HOOK_SECRET: "v1,whsec_+MGBB5HlwmiVEtF39l8a73U9xuIKvoj/wVb5aIvOecM=", OTP_HMAC_SECRET: E2E_OTP_HMAC_SECRET }

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test tagged @nightly (the axe scans) runs only when E2E_NIGHTLY is set:
  // CI sets it for the nightly run and a run started by hand.
  grepInvert: process.env.E2E_NIGHTLY ? undefined : /@nightly/,
  retries: process.env.CI ? 1 : 0,
  // The JSON report is what scripts/e2e-shards.mjs checks after a shard ran,
  // and where the shards' measured seconds come from.
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }], ["json", { outputFile: "test-results/e2e-results.json" }]]
    : "list",
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: [FAILS_SPECS, ...LEFT_OUT] },
    {
      name: "turnstile-fails",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${E2E_TURNSTILE_FAILS_PORT}` },
      testMatch: FAILS_SPECS,
    },
  ],
  webServer: [
    {
      // CI builds in its own step first.
      command: process.env.CI ? `npx next start -p ${E2E_PORT}` : `npm run build && npx next start -p ${E2E_PORT}`,
      url: `http://localhost:${E2E_PORT}`,
      // Locally, a server already on the port (`npm run e2e:serve`) is reused so
      // reruns skip the build. Global setup then refuses it unless it serves this
      // checkout's own build. CI always builds fresh.
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
      // The site key is built into the page, so it is set for the build too.
      env: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY: TURNSTILE_PASSES, ...INVITE_BUDGET, ...LINK_LIMITS, ...SMS },
    },
    {
      // The same build, started once the first server is up, with the secret
      // that always fails.
      command: `npx next start -p ${E2E_TURNSTILE_FAILS_PORT}`,
      url: `http://localhost:${E2E_TURNSTILE_FAILS_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY: TURNSTILE_FAILS, ...INVITE_BUDGET, ...LINK_LIMITS, ...SMS },
    },
  ],
})
