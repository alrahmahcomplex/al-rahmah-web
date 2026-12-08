import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { agentSheet, findAgent } from "./agents-list"
import { signInOnce } from "./log-in"

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A leading 7 keeps it clear of the seeded 700 000 numbers.
function mobile() {
  return `07${String(randomInt(10_000_000, 100_000_000))}`
}

function spaced(local: string) {
  return `+255 ${local.slice(1, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
}

function freshCode() {
  const letter = () => String.fromCharCode(65 + randomInt(0, 26))
  return `E${letter()}${letter()}-${randomInt(100, 1000)}`
}

test.describe("adding an agent", () => {
  test("the Manager checks the normalised details before saving, and the agent is Approved", async ({ page }) => {
    const fullName = `Neema Asha ${randomUUID().slice(0, 6)}`
    const phone = mobile()
    const code = freshCode()
    const mailbox = `neema-${randomUUID().slice(0, 8)}`
    await signIn(page, MANAGER)
    await page.goto("/staff/agents")
    await page.getByRole("button", { name: "Add agent" }).click()

    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Full name").fill(`  ${fullName}  `)
    await dialog.getByLabel("Mobile").fill(phone)
    await dialog.getByLabel("Email").fill(`${mailbox.toUpperCase()}@Example.TEST`)
    await dialog.getByLabel("Existing code").fill(code.toLowerCase())
    await dialog.getByRole("button", { name: "Check details" }).click()

    const summary = dialog.getByRole("definition")
    await expect(dialog.getByRole("heading", { name: "Check before saving" })).toBeVisible()
    await expect(summary.filter({ hasText: fullName })).toHaveCount(1)
    await expect(summary.filter({ hasText: spaced(phone) })).toHaveCount(1)
    await expect(summary.filter({ hasText: `${mailbox}@example.test` })).toHaveCount(1)
    await expect(summary.filter({ hasText: code })).toHaveCount(1)

    await dialog.getByRole("button", { name: "Create agent" }).click()
    await expect(page.getByText(`${fullName} (${code}) is added and Approved.`)).toBeVisible()

    const row = await findAgent(page, { code })
    await expect(row).toContainText("Approved")
    await row.click()
    const sheet = agentSheet(page, fullName)
    await expect(sheet).toContainText(MANAGER.name)
  })
})
