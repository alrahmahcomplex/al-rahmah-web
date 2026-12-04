import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { registerApprovedAgent, registerPendingAgent as makePendingAgent } from "../tests/support/agents"
import { ACCOUNTANT, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { agentRow, agentSheet, findAgent, moreAction, openAgent } from "./agents-list"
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

async function approvedAgent() {
  const fullName = `Imani Edit ${randomUUID().slice(0, 6)}`
  const phone = `07${String(randomInt(10_000_000, 100_000_000))}`
  const { id, code } = await registerApprovedAgent(MANAGER, { fullName, phone })
  return { id, fullName, code }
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

  test("the Manager corrects an agent's name: the code follows the new initials, and the old code stops working", async ({ page }) => {
    const agent = await approvedAgent()
    const number = agent.code.slice(4)
    const renamed = `IMANI EDIT KASSIM${randomUUID().slice(0, 4).replace(/\d/g, "X").toUpperCase()}`
    await signIn(page, MANAGER)

    const sheet = await openAgent(page, agent)
    await sheet.getByRole("button", { name: "Edit agent" }).click()
    const edit = page.getByRole("dialog", { name: `Edit ${agent.fullName.toUpperCase()}` })
    const save = edit.getByRole("button", { name: "Save" })
    // Save stays off until a box changes.
    await expect(save).toBeDisabled()
    await expect(edit.getByLabel("Full name")).toHaveValue(agent.fullName.toUpperCase())

    await edit.getByLabel("Full name").fill(renamed)
    await expect(edit.getByLabel("Code")).toHaveValue(`IEK-${number}`)
    await expect(edit).toContainText(`Follows the name. ${agent.code} stops working.`)
    await expect(save).toBeEnabled()
    await save.click()

    await expect(page.getByText(`Saved. New code IEK-${number}.`)).toBeVisible()
    // Back to the details, under the new name.
    const after = agentSheet(page, renamed)
    await expect(after).toContainText(`IEK-${number}`)
    await expect(await findAgent(page, { code: `IEK-${number}` })).toContainText(renamed)
    // The old code finds no one.
    await page.goto(`/staff/agents?q=${agent.code}`)
    await expect(page.getByText(`No agent matches “${agent.code}”.`)).toBeVisible()
  })

  test("Back returns from Edit agent to the details, and a code applicants carry is locked", async ({ page }) => {
    const agent = await registerPendingAgent()
    await signIn(page, MANAGER)

    const sheet = await openAgent(page, agent)
    await moreAction(page, sheet, agent.fullName, "Edit agent")
    const edit = page.getByRole("dialog", { name: `Edit ${agent.fullName.toUpperCase()}` })
    await expect(edit.getByLabel("Code")).toBeEditable()
    await edit.getByRole("button", { name: "Back" }).click()
    await expect(agentSheet(page, agent.fullName)).toContainText("Not yet")

    // The seeded BJN-402 has an applicant carrying the code: the Code box is locked, with the reason under it. Nothing is saved.
    const seeded = await openAgent(page, { fullName: "Baraka Juma Njoroge", code: "BJN-402" })
    await seeded.getByRole("button", { name: "Edit agent" }).click()
    const locked = page.getByRole("dialog", { name: "Edit BARAKA JUMA NJOROGE" })
    await expect(locked.getByLabel("Code")).not.toBeEditable()
    await expect(locked.getByLabel("Code")).toHaveAccessibleDescription("1 applicant carries this code, so it stays.")
  })

  test("the Accountant reads every agent, with no actions", async ({ page }) => {
    await signIn(page, ACCOUNTANT)
    // Every page the Accountant opens from the sidebar is in the new shell,
    // which shows no counts to anyone (#323, #328): the entry is its label.
    await expect(agentsLink(page)).toHaveAccessibleName("Marketing Agents")
    await agentsLink(page).click()

    await expect(page.getByRole("table", { name: "Marketing Agents" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Add agent" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Send invites" })).toHaveCount(0)
    await expect(page.getByRole("link", { name: "Import" })).toHaveCount(0)

    // The seeded Approved agent, with who approved them.
    await page.getByLabel("Search agents by name, code or mobile").fill("Baraka Juma")
    await agentRow(page, "BJN-402").click()
    const approved = agentSheet(page, "Baraka Juma Njoroge")
    await expect(approved).toContainText("BJN-402")
    await expect(approved).toContainText("Approved")
    await expect(approved).toContainText(MANAGER.name)
    await expect(approved.getByRole("button", { name: /Edit agent|More for|Send invite|Approve/ })).toHaveCount(0)
    await page.keyboard.press("Escape")

    // Pending agents too, still with nothing to approve them by.
    const agent = await registerPendingAgent()
    const pending = await openAgent(page, agent)
    await expect(pending).toContainText("Pending")
    await expect(pending.getByRole("button", { name: /Approve|Edit agent|More for/ })).toHaveCount(0)
  })
})
