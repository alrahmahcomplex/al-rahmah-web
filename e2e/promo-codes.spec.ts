import { randomInt } from "node:crypto"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"

// The Promo codes table (#817): a row opens the code's sheet over the list as
// it was searched, and Pause there shows in the row.

test("a code is found, paused from its sheet, and the search stays", async ({ page }) => {
  const code = `E2E${randomInt(1e6, 1e7)}`
  const manager = await signedIn(MANAGER)
  const made = await manager.rpc("create_promo_code", { name: "Test campaign", code, amount: 15_000, ends_on: null, note: null }).single<{ id: string }>()
  if (made.error) throw new Error(`setup failed: ${made.error.message}`)

  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto("/staff/promo-codes")
  await expect(page.getByRole("button", { name: "New Promo code" })).toBeVisible()
  await page.getByRole("searchbox", { name: /Search the Promo codes/ }).fill(code)
  const row = page.locator(`tr[data-row="${made.data.id}"]`)
  await expect(page.locator("tr[data-row]")).toHaveCount(1)
  await expect(row).toContainText("TZS 35,000")

  await row.getByText("Test campaign").click()
  const sheet = page.getByRole("dialog", { name: code })
  await sheet.getByRole("button", { name: "Pause code" }).click()
  await sheet.getByLabel("Reason").fill("The campaign is over for now")
  await sheet.getByRole("button", { name: "Pause code" }).last().click()
  await expect(sheet).toBeHidden()
  await expect(row).toContainText("Paused")
  await expect(page.getByRole("searchbox", { name: /Search the Promo codes/ })).toHaveValue(code)
})

test("staff who can't manage discounts open a code but can't make one", async ({ page }) => {
  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto("/staff/promo-codes")
  await expect(page.getByRole("button", { name: "More actions" })).toBeVisible()
  await expect(page.getByRole("button", { name: "New Promo code" })).toHaveCount(0)
})
