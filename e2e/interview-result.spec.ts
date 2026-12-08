import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { dayFirst } from "./kit-parts"

import { tanzaniaToday } from "@/lib/school-calendar"
import { registerForInterview } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"

import { secretClient, signedIn } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// Recording and correcting an interview result on the lead screen's
// interview panel.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A lead of the test's own as the Admission form makes it, Applied, and
// registered for interview.
async function registeredLead() {
  const created = await createLead(secretClient(), {
    guardian: {
      contact: { fullName: "Result Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Candidate ${randomUUID().slice(0, 6)}`, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return created.data.leadId
}

const panel = (page: Page) => page.getByRole("region", { name: "Interview" })

test.describe("recording an interview result", () => {
  test("Admissions Staff record a result on an Applied lead, then correct it", async ({ page }) => {
    const lead = await registeredLead()
    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead, "Interview"))
    await expect(panel(page)).toContainText("No result yet")

    // The first recording: the date starts at today in Tanzania.
    await panel(page).getByRole("button", { name: "Record result" }).click()
    const form = panel(page).getByRole("form", { name: "Record result" })
    await expect(form.getByLabel("Interview date")).toHaveValue(dayFirst(today))
    await form.locator("label").filter({ hasText: "Passed" }).click()
    await form.getByLabel("Score (%)").fill("64.5")
    await form.getByRole("button", { name: "Save result" }).click()

    await expect(panel(page).getByRole("status")).toHaveText("Result recorded. The applicant is Interviewed.")
    await expect(panel(page).getByText("64.5%", { exact: true })).toBeVisible()
    await expect(panel(page).getByText("Complete enrollment", { exact: true })).toBeVisible()
    await expect(page.getByText("Interviewed", { exact: true }).first()).toBeVisible()

    // The correction starts from what was recorded.
    await panel(page).getByRole("button", { name: "Correct result" }).click()
    const correction = panel(page).getByRole("form", { name: "Correct result" })
    await expect(correction.getByLabel("Passed")).toBeChecked()
    await expect(correction.getByLabel("Score (%)")).toHaveValue("64.5")
    await correction.locator("label").filter({ hasText: "Failed" }).click()
    await correction.getByLabel("Score (%)").fill("38")
    await correction.getByRole("button", { name: "Save correction" }).click()

    await expect(panel(page).getByRole("status")).toHaveText("Result corrected. The history keeps the earlier values.")
    await expect(panel(page).getByText("38%", { exact: true })).toBeVisible()
    await expect(panel(page).getByText("Contact the admissions office", { exact: true })).toBeVisible()

    // The history keeps both, and the visit the first recording made.
    await openLeadHistoryAsSuperAdmin(page, lead)
    await expect(page.getByText("recorded the interview result")).toBeVisible()
    await expect(page.getByText("corrected the interview result")).toBeVisible()
    await expect(page.getByText("recorded a visit")).toBeVisible()
    await expect(page.getByText("moved the applicant to Interviewed")).toBeVisible()
  })
})
