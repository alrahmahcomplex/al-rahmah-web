import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { currentAdmissionYear } from "../lib/school-calendar"
import { registerApprovedAgent } from "../tests/support/agents"
import { studentLead } from "../tests/support/agent-students"
import { ACCOUNTANT, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { agentSheet, openAgent } from "./agents-list"
import { signInOnce } from "./log-in"

// An agent's record page (#670): opened from the list's sheet, its students
// by year, a student's sheet and the full record. Each test makes its own
// agent and students with invented names.

const thisYear = currentAdmissionYear()
const lastYear = thisYear - 1

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

async function agentWithStudents() {
  const fullName = `Zawadi Rekodi ${randomUUID().slice(0, 6)}`
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  const phone = `07${String(randomInt(10_000_000, 100_000_000))}`
  const { id, code } = await registerApprovedAgent(MANAGER, { fullName, phone })
  const now = await studentLead({ name: `Amani Rekodi ${randomUUID().slice(0, 4)}`, code, year: thisYear })
  const last = await studentLead({ name: `Baraka Rekodi ${randomUUID().slice(0, 4)}`, code, year: lastYear })
  return { id, fullName, code, now, last }
}

test("the Manager opens an agent's record, switches the year and opens a student's full record", async ({ page }) => {
  const agent = await agentWithStudents()
  const name = agent.fullName.toUpperCase()
  await signIn(page, MANAGER)

  const sheet = await openAgent(page, agent)
  await sheet.getByRole("link", { name: "Open full record" }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/agents/${agent.id}$`))
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible()
  await expect(page.getByRole("button", { name: "Edit agent" })).toBeVisible()

  // This admission year's student; last year's is a pick away.
  const table = page.getByRole("table", { name: `Students for ${thisYear}` })
  await expect(table.getByRole("row", { name: /: open the student$/ })).toHaveCount(1)
  await page.getByRole("combobox", { name: "Enrollment year" }).click()
  await page.getByRole("option", { name: new RegExp(`^${lastYear}`) }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/agents/${agent.id}\\?year=${lastYear}$`))
  // The year is the record's own step: Back returns to the list as it was.
  await page.getByRole("link", { name: "Back to Marketing Agents" }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/agents\\?q=${agent.code}`))
  await page.goForward()
  await expect(page).toHaveURL(new RegExp(`/staff/agents/${agent.id}\\?year=${lastYear}$`))
  const lastTable = page.getByRole("table", { name: `Students for ${lastYear}` })
  const row = lastTable.getByRole("row", { name: /^BARAKA REKODI .*: open the student$/ })
  await expect(row).toHaveCount(1)

  await row.click()
  const student = page.getByRole("dialog", { name: /^BARAKA REKODI / })
  await expect(student).toBeVisible()
  await student.getByRole("link", { name: "Open full record" }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/applicants/${agent.last}`))

  // Back on the record, Details opens the agent's sheet with no foot.
  await page.goto(`/staff/agents/${agent.id}`)
  await page.getByRole("button", { name: "Details" }).first().click()
  const details = agentSheet(page, agent.fullName)
  await expect(details).toContainText(agent.code)
  await expect(details.getByRole("link", { name: "Open full record" })).toHaveCount(0)
})

test("a viewer gets the record with Details and no actions", async ({ page }) => {
  const agent = await agentWithStudents()
  await signIn(page, ACCOUNTANT)

  await page.goto(`/staff/agents/${agent.id}`)
  await expect(page.getByRole("heading", { name: agent.fullName.toUpperCase(), level: 1 })).toBeVisible()
  await expect(page.getByRole("button", { name: "Details" }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Edit agent" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(0)
  await expect(page.getByRole("table", { name: `Students for ${thisYear}` }).getByRole("row", { name: /: open the student$/ })).toHaveCount(1)
})
