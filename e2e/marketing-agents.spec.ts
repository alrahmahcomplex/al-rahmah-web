import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { registerPendingAgent as makePendingAgent } from "../tests/support/agents"
import { MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { agentRow, agentSheet } from "./agents-list"
import { signInOnce } from "./log-in"

// The Marketing Agents list, its side sheet and Edit agent (#669), as the
// Admissions Manager and the Accountant use them. Each test makes agents of
// its own, so reruns never meet one an earlier run changed. The seeded agents
// stay as they are.

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

async function registerPendingAgent() {
  const fullName = `Rehema Agent ${randomUUID().slice(0, 6)}`
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  const phone = `07${String(randomInt(10_000_000, 100_000_000))}`
  const { code } = await makePendingAgent({ fullName, phone })
  const digits = phone.slice(1)
  return {
    fullName,
    code,
    phone: `+255${digits}`,
    displayPhone: `+255 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`,
  }
}

const agentsLink = (page: Page) => page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: /^Marketing Agents/ })

test.describe("Marketing Agents", () => {
  test("the Manager finds a Pending agent as they type, checks them in the sheet and approves them", async ({ page }) => {
    const agent = await registerPendingAgent()
    const name = agent.fullName.toUpperCase()
    await signIn(page, MANAGER)

    await agentsLink(page).click()
    await expect(page.getByRole("heading", { name: "Marketing Agents", exact: true })).toBeVisible()
    await expect(page.getByRole("table", { name: "Marketing Agents" })).toBeVisible()

    // Search as you type, by the code's start; the row shows the name in capitals and the mobile under it.
    await page.getByLabel("Search agents by name, code or mobile").fill(agent.code.toLowerCase())
    await expect(page).toHaveURL(new RegExp(`q=${agent.code.toLowerCase()}`))
    const row = agentRow(page, agent.code)
    await expect(row).toContainText(name)
    await expect(row).toContainText(agent.displayPhone)
    await expect(row).toContainText("Pending")
    // Rows hold no buttons: the row opens the sheet.
    await expect(row.getByRole("button")).toHaveCount(0)
    await row.click()

    const sheet = agentSheet(page, agent.fullName)
    await expect(sheet).toContainText(agent.code)
    await expect(sheet).toContainText("Not yet")
    await expect(sheet.getByRole("link", { name: agent.displayPhone })).toHaveAttribute("href", `tel:${agent.phone}`)
    await expect(page).toHaveURL(/open=/)

    await sheet.getByRole("button", { name: "Approve", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: `Approve ${name}?` })
    await expect(dialog).toContainText(agent.code)
    await dialog.getByRole("button", { name: `Approve ${agent.code}` }).click()

    await expect(page.getByText(`${name} (${agent.code}) is Approved.`)).toBeVisible()
    await expect(sheet).toContainText(MANAGER.name)
    await expect(sheet.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0)
    await expect(sheet.getByRole("button", { name: "Edit agent" })).toBeVisible()
    // The open sheet hides the list; closed, the row shows the new status.
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await expect(row).toContainText("Approved")
  })
})
