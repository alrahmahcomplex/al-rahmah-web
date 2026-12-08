import { expect, test } from "./staff-test"

import { MANAGER, SEEDED_AGENT } from "../tests/support/fixtures"
import { logIn } from "./log-in"

// Supabase's CAPTCHA protection (#268), against local Supabase with it on
// (supabase/config.toml) and Cloudflare's always-pass Turnstile test keys.
// Sign-in sends the widget's token to Supabase; the reset form sends with the
// secret key, which Supabase doesn't ask for a token. A direct call with the
// publishable key and no token is refused. Seeded fixtures and example.test
// emails only.

function env(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} must be set in .env.local. See .env.example.`)
  return value
}

test.describe("with Supabase's CAPTCHA protection on", () => {
  test("a wrong password still says wrong password, and a fresh check lets the right one in", async ({ page }) => {
    await logIn(page, MANAGER.email, "not-the-password")
    await expect(page.locator("form").getByRole("alert")).toContainText("Barua pepe, namba ya simu au nenosiri si sahihi.")

    // The spent token was replaced, so a second try on the same page works.
    await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, { timeout: 20_000 })
    await page.getByLabel("Barua pepe").fill(MANAGER.email)
    await page.getByLabel("Nenosiri", { exact: true }).fill(MANAGER.password)
    await page.getByRole("button", { name: "Ingia" }).click()
    await expect(page).toHaveURL(/\/staff$/)
  })

  test("a direct call with the publishable key and no token is refused", async () => {
    const url = env("NEXT_PUBLIC_SUPABASE_URL")
    const headers = { apikey: env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), "content-type": "application/json" }

    const recover = await fetch(`${url}/auth/v1/recover`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email: SEEDED_AGENT.email }),
    })
    expect(recover.status).toBeGreaterThanOrEqual(400)
    expect(recover.status).toBeLessThan(500)
    expect(((await recover.json()) as { error_code?: string }).error_code).toBe("captcha_failed")

    const password = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email: MANAGER.email, password: MANAGER.password }),
    })
    expect(password.status).toBeGreaterThanOrEqual(400)
    expect(password.status).toBeLessThan(500)
    expect(((await password.json()) as { error_code?: string }).error_code).toBe("captcha_failed")
  })
})
