import { randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { signInAsSuperAdmin } from "./super-admin"

// A permission that needs another (#244, #460): on the Super Admin's role
// pane, selecting Record campus visits selects View school-fee payments,
// clearing that clears both, and the needed one shows beside it. Every role
// holds View applicants (#622), so it has no box and View reports names none.

const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`
const callout = (page: Page) => page.getByTestId("role-outcome")
const PAYMENTS = "View school-fee payments"
const VISITS = "Record campus visits"

async function save(page: Page) {
  await page.getByRole("region", { name: "Unsaved changes" }).getByRole("button", { name: "Save changes" }).click()
  await expect(page.getByRole("region", { name: "Unsaved changes" })).toHaveCount(0)
}

test("selecting Record campus visits selects View school-fee payments, and clearing that clears both", async ({ page }) => {
  const name = unique("Desk")
  await signInAsSuperAdmin(page)
  await page.goto("/staff/roles")

  const rail = page.getByRole("navigation", { name: "Roles" })
  await rail.getByLabel("Role name").fill(name)
  await rail.getByRole("button", { name: "Add" }).click()
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible()

  await expect(page.getByRole("checkbox", { name: "View applicants and their history", exact: true })).toHaveCount(0)
  await expect(page.getByRole("checkbox", { name: "View reports", exact: true })).not.toHaveAccessibleDescription(/Needs/)
  const payments = page.getByRole("checkbox", { name: PAYMENTS, exact: true })
  const visits = page.getByRole("checkbox", { name: VISITS, exact: true })
  await expect(visits).toHaveAccessibleDescription(`Needs “${PAYMENTS}”. Selecting this selects it too; clearing that clears this.`)

  await visits.click()
  await expect(visits).toBeChecked()
  await expect(payments).toBeChecked()
  await save(page)
  await expect(callout(page)).toHaveText(`Saved 2 changes to ${name}.Can now: ${VISITS}, ${PAYMENTS}.`)

  // Survives a reload: the database holds both.
  await page.reload()
  await expect(visits).toBeChecked()
  await expect(payments).toBeChecked()

  await payments.click()
  await expect(payments).not.toBeChecked()
  await expect(visits).not.toBeChecked()
  await save(page)
  await expect(callout(page)).toHaveText(`Saved 2 changes to ${name}.Can no longer: ${VISITS}, ${PAYMENTS}.`)
})
