import { randomInt } from "node:crypto"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"

// The Promo codes table (#817): a row opens the code's sheet over the list as
// it was searched, and Pause there shows in the row.

async function makeCode() {
  const code = `E2E${randomInt(1e6, 1e7)}`
  const manager = await signedIn(MANAGER)
  const made = await manager.rpc("create_promo_code", { name: "Test campaign", code, amount: 15_000, ends_on: null, note: null }).single<{ id: string }>()
  if (made.error) throw new Error(`setup failed: ${made.error.message}`)
  return { code, id: made.data.id }
}

test("a code is found, paused from its sheet, and the search stays", async ({ page }) => {
  const { code, id } = await makeCode()

  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto("/staff/promo-codes")
  await expect(page.getByRole("button", { name: "New Promo code" })).toBeVisible()
  await page.getByRole("searchbox", { name: /Search the Promo codes/ }).fill(code)
  const row = page.locator(`tr[data-row="${id}"]`)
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

// Edit mode (#823). How it treats a colleague's change, refusals and leaving is Interviews' own mode, covered by interviews-edit.spec.ts.
test("a name and a discount change in the table, wait for the Save check and its reason, and are saved with the fee after them", async ({ page }) => {
  const { code, id } = await makeCode()
  const cell = (key: string) => page.locator(`tr[data-row="${id}"] [data-cell="${key}"]`)
  const type = async (key: string, text: string) => {
    await cell(key).click()
    await cell(key).getByRole("textbox").fill(text)
    await page.keyboard.press("Enter")
  }

  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto(`/staff/promo-codes?q=${code}`)
  await expect(page.locator("tr[data-row]")).toHaveCount(1)
  await page.getByRole("button", { name: "Edit the table" }).click()
  await type("name", "Open day")
  await type("discount", "20,000")

  await page.getByRole("button", { name: "Save changes" }).click()
  const check = page.getByRole("dialog", { name: "Check your 2 changes" })
  const save = check.getByRole("button", { name: "Save 2 changes" })
  await expect(save).toBeDisabled()
  await check.getByRole("textbox", { name: "Reason" }).fill("A sample reason")
  await save.click()
  await expect(page.getByText("2 changes saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(cell("fee")).toContainText("TZS 30,000")

  await page.reload()
  await expect(cell("name")).toContainText("Open day")
  await expect(cell("discount")).toContainText("TZS 20,000")
  await expect(cell("fee")).toContainText("TZS 30,000")
})

test("staff who can't manage discounts open a code but can't make or change one", async ({ page }) => {
  const { code, id } = await makeCode()
  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto("/staff/promo-codes")
  await expect(page.getByRole("button", { name: "More actions" })).toBeVisible()
  await expect(page.getByRole("button", { name: "New Promo code" })).toHaveCount(0)

  await page.getByRole("searchbox", { name: /Search the Promo codes/ }).fill(code)
  await page.locator(`tr[data-row="${id}"]`).getByText("Test campaign").click()
  const sheet = page.getByRole("dialog", { name: code })
  await expect(sheet.getByText("TZS 15,000 off, fee TZS 35,000")).toBeVisible()
  await expect(sheet.getByRole("button", { name: /^(Pause|Resume|End|Delete) code$|^Save$/ })).toHaveCount(0)
  await expect(sheet.getByRole("textbox")).toHaveCount(0)
})
