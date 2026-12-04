import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { admissionYears } from "@/lib/admission-form"
import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"
import { setLeadReferralCode } from "@/lib/services/referral"

import { registerApprovedAgent } from "../tests/support/agents"
import { secretClient, signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { family, openQuestion, PHONE_WIDTH, toCode, toSend, setLanguageCookie, WORDS, type Lang } from "./admission-form"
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

// The Manager's action, as the screen calls it, for a test's setup.
async function changeStatus(agentId: string, kind: "switched_off" | "retired") {
  const { error } = await (await signedIn(MANAGER)).rpc("change_marketing_agent_status", { agent_id: agentId, kind, reason: "E2E setup" })
  if (error) throw new Error(`could not change the agent's status: ${error.message}`)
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

  test("the Manager retires an agent from the sheet: the dialog lists the families and asks for a reason", async ({ page }) => {
    const agent = await approvedAgent()
    for (let i = 0; i < 2; i++) await leadWithCode(agent.code)
    await signIn(page, MANAGER)

    const sheet = await openAgent(page, agent)
    await moreAction(page, sheet, agent.fullName, "Retire")

    const dialog = page.getByRole("dialog", { name: `Retire ${agent.fullName}?` })
    await expect(dialog.getByRole("list", { name: "Families not yet Paid" }).getByRole("listitem")).toHaveCount(2)
    const confirm = dialog.getByRole("button", { name: `Retire ${agent.code}` })
    await expect(confirm).toBeDisabled()
    // The keyboard alone reaches the reason: Tab moves focus down the dialog to it.
    const reason = dialog.getByLabel("Reason")
    for (let i = 0; i < 10 && !(await reason.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab")
    }
    await expect(reason).toBeFocused()
    await page.keyboard.type("Has left the school")
    await expect(confirm).toBeEnabled()
    await confirm.click()

    await expect(page.getByText(`${agent.fullName} (${agent.code}) is retired.`, { exact: false })).toBeVisible()
  })

  test("a retired record is hidden from the list until Retired is picked, with who retired it", async ({ page }) => {
    const agent = await approvedAgent()
    await changeStatus(agent.id, "retired")
    await signIn(page, MANAGER)

    await page.goto(`/staff/agents?q=${encodeURIComponent(agent.code)}`)
    await expect(page.getByText(`No agent matches “${agent.code}”.`)).toBeVisible()

    await page.getByRole("button", { name: /^Status/ }).first().click()
    await page.getByRole("dialog", { name: "Status", exact: true }).getByText("Retired", { exact: true }).click()
    await page.keyboard.press("Escape")
    await expect(page).toHaveURL(/status=retired/)
    const row = agentRow(page, agent.code)
    await expect(row).toContainText("Retired")
    await row.click()
    const sheet = page.getByRole("dialog", { name: agent.fullName.toUpperCase(), exact: true })
    await expect(sheet).toContainText(`Retired by ${MANAGER.name} on`)
    // A retired record has no actions left for a Manager without Delete records.
    await expect(sheet.getByRole("button", { name: /Edit agent|More for|Approve|Send invite/ })).toHaveCount(0)
  })
})

test.describe("the Admission form", () => {
  test.use({ viewport: PHONE_WIDTH })

  const nextYear = String(admissionYears()[1])

  async function toReview(page: Page, lang: Lang) {
    await toCode(page, lang, family(), nextYear)
  }

  test("a switched-off code says it gives no discount for now, in Swahili and English, at the full fee", async ({ page }) => {
    const agent = await approvedAgent()
    await changeStatus(agent.id, "switched_off")

    await setLanguageCookie(page.context(), "sw")
    await page.goto("/apply")
    await toReview(page, "sw")
    const field = openQuestion(page).getByLabel(WORDS.sw.codeLabel)
    await field.fill(agent.code.toLowerCase())
    await field.blur()
    await expect(page.getByText("Code hii haitoi punguzo kwa sasa. Unaweza kutuma fomu.")).toBeVisible()
    await toSend(page, "sw")
    await expect(page.getByText(/^TZS 50,000 · Mwanafunzi 1$/)).toBeVisible()

    await setLanguageCookie(page.context(), "en")
    // A fresh form, not the tab's draft of the one above.
    await page.evaluate(() => window.sessionStorage.clear())
    await page.goto("/apply")
    await toReview(page, "en")
    await openQuestion(page).getByLabel(WORDS.en.codeLabel).fill(agent.code)
    await openQuestion(page).getByLabel(WORDS.en.codeLabel).blur()
    await expect(page.getByText("This code gives no discount at the moment. You can still send the form.")).toBeVisible()
    await toSend(page, "en")
    await expect(page.getByText(/^TZS 50,000 · 1 student$/)).toBeVisible()
  })
})
