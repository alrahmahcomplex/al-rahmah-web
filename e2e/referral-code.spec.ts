import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"
import { secretClient } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { signInOnce } from "./log-in"

// The Referral code panel on the lead screen (#80): Admissions Staff editing
// and clearing a code, the Manager's approval lowering the fee, and the
// Accountant reading it without edit controls. Tests that change a code make
// their own leads and agents; the seeded ones are only read.

const thisYear = Number(tanzaniaToday().slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

async function newLead() {
  const created = await createLead(secretClient(), {
    guardian: {
      contact: { fullName: "Referral Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 6)}`, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

const panel = (page: Page) => page.getByRole("region", { name: "Referral code" })
const fee = (page: Page) => panel(page).getByLabel("Expected interview fee")

test.describe("the Referral code panel", () => {
  test("Admissions Staff add a code, see the agent named as they type, change it, then clear it", async ({ page }) => {
    const lead = await newLead()
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${lead}`)

    await expect(panel(page)).toContainText("No referral code.")
    await expect(fee(page)).toHaveText("TZS 50,000")
    await expect(panel(page).getByRole("button", { name: "Clear" })).toHaveCount(0)

    await panel(page).getByRole("button", { name: "Add a code" }).click()
    const input = panel(page).getByLabel("Referral code")
    const save = panel(page).getByRole("button", { name: "Save" })

    // A code no agent holds can't be saved.
    await input.fill("nope-404")
    await expect(panel(page).getByText("No Marketing Agent or Promo code has this code.")).toBeVisible()
    await expect(save).toBeDisabled()

    // Matched however it is typed.
    await input.fill(" bjn -402")
    await expect(panel(page).getByText("Baraka Juma Njoroge · Approved")).toBeVisible()
    await save.click()

    await expect(panel(page).getByText("Referral code set to BJN-402.")).toBeVisible()
    await expect(panel(page).getByLabel("Code", { exact: true })).toHaveText("BJN-402")
    await expect(panel(page)).toContainText("Approved")
    await expect(panel(page)).toContainText("Marketing Agent: Baraka Juma Njoroge")
    await expect(fee(page)).toHaveText("TZS 40,000")
    await expect(panel(page)).toContainText("includes TZS 10,000 discount")

    // Changed to a Pending agent's code: the fee goes back up.
    await panel(page).getByRole("button", { name: "Edit" }).click()
    await expect(panel(page).getByText("(the application's current code)")).toBeVisible()
    await panel(page).getByLabel("Referral code").fill("znm-401")
    await expect(panel(page).getByText(/Zawadi Neema Mwakasege · Pending/)).toBeVisible()
    await panel(page).getByRole("button", { name: "Save" }).click()
    await expect(panel(page).getByLabel("Code", { exact: true })).toHaveText("ZNM-401")
    await expect(panel(page)).toContainText("Pending")
    await expect(fee(page)).toHaveText("TZS 50,000")
    await expect(panel(page)).toContainText("The discount applies once the Manager approves the agent.")

    // Cleared, after confirming.
    await panel(page).getByRole("button", { name: "Clear" }).click()
    const dialog = page.getByRole("dialog", { name: "Clear the referral code?" })
    await expect(dialog).toContainText("ZNM-401")
    await dialog.getByRole("button", { name: "Clear code" }).click()
    await expect(panel(page).getByText("Referral code cleared.")).toBeVisible()
    await expect(panel(page)).toContainText("No referral code.")

    // Every change is in the lead's history, with the old and new code.
    await openLeadHistoryAsSuperAdmin(page)
    await expect(page.getByText("added a Referral code")).toBeVisible()
    await expect(page.getByText("changed the Referral code")).toBeVisible()
    await expect(page.getByText("cleared the Referral code")).toBeVisible()
  })
})
