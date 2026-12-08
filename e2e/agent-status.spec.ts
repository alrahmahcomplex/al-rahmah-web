import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"
import { setLeadReferralCode } from "@/lib/services/referral"

import { registerApprovedAgent } from "../tests/support/agents"
import { secretClient, signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { agentRow, moreAction, openAgent } from "./agents-list"
import { signInOnce } from "./log-in"

// Switching an agent off and retiring them (#187): the Manager's dialog with
// the families it changes, the Retired filter, the lead's fee line, and the
// Admission form's note for a switched-off code. Every agent and lead is the
// test's own; the seeded agents stay as they are.

const thisYear = Number(tanzaniaToday().slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// An Approved agent of the test's own, registered and approved in one
// transaction so the Marketing Agents spec never sees it Pending.
async function approvedAgent() {
  const fullName = `Imani Status ${randomUUID().slice(0, 6)}`
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  const phone = `07${String(randomInt(10_000_000, 100_000_000))}`
  const { id, code } = await registerApprovedAgent(MANAGER, { fullName, phone })
  return { id, fullName, code }
}

async function leadWithCode(code: string) {
  const student = `Pupil ${randomUUID().slice(0, 6)}`
  const created = await createLead(secretClient(), {
    guardian: {
      contact: { fullName: "Status Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: student, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const set = await setLeadReferralCode(await signedIn(ADMISSIONS), created.data.leadId, code)
  if (!set.ok) throw new Error(`could not set the code: ${set.error}`)
  return { leadId: created.data.leadId, student }
}

test.describe("switching an agent off and retiring them", () => {
  test("the Manager sees the families a switch-off changes, gives a reason, and the lead's fee loses the discount", async ({ page }) => {
    const agent = await approvedAgent()
    const lead = await leadWithCode(agent.code)
    await signIn(page, MANAGER)

    const sheet = await openAgent(page, agent)
    await moreAction(page, sheet, agent.fullName, "Switch off")

    const dialog = page.getByRole("dialog", { name: `Switch off ${agent.fullName}?` })
    await expect(dialog.getByText("This changes the interview fee for 1 family not yet Paid.")).toBeVisible()
    const families = dialog.getByRole("list", { name: "Families not yet Paid" })
    await expect(families.getByRole("listitem")).toHaveCount(1)
    await expect(families).toContainText(lead.student)
    await expect(families).toContainText("Status Parent")
    await expect(families).toContainText("TZS 40,000 → TZS 50,000")
    await expect(dialog.getByText("Code ya punguzo mliyotumia haitoi punguzo kwa sasa. Ada ya usaili sasa ni TZS 50,000 kwa kila mtoto.")).toBeVisible()

    // A reason is required: confirm stays disabled while Reason is empty or only spaces.
    const confirm = dialog.getByRole("button", { name: `Switch off ${agent.code}` })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel("Reason").fill("   ")
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel("Reason").fill("Has left the school")
    await expect(confirm).toBeEnabled()
    await confirm.click()

    await expect(page.getByText(`${agent.fullName} (${agent.code}) is switched off. 1 family's interview fee changed.`)).toBeVisible()
    await expect(sheet).toContainText(`Switched off by ${MANAGER.name} on`)
    await sheet.getByRole("button", { name: `More for ${agent.fullName.toUpperCase()}` }).click()
    await expect(page.getByRole("dialog", { name: "More actions" }).getByRole("button", { name: "Switch on", exact: true })).toBeVisible()
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await expect(agentRow(page, agent.code)).toContainText("Switched off")

    await page.goto(`/staff/applicants/${lead.leadId}`)
    const panel = page.getByRole("region", { name: "Referral code" })
    await expect(panel).toContainText("Switched off")
    await expect(panel.getByLabel("Expected interview fee")).toHaveText("TZS 50,000")
    await expect(panel).toContainText("No discount: code switched off on")
  })
})
