import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"

import { secretClient } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// Registering a lead for interview on the lead screen's interview panel.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A lead of the test's own, as the Admission form makes it: Applied.
async function newLead() {
  const name = `Candidate ${randomUUID().slice(0, 6)}`
  const created = await createLead(secretClient(), {
    guardian: {
      contact: { fullName: "Interview Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: name, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return { id: created.data.leadId, name, admissionNumber: created.data.admissionNumber }
}

const panel = (page: Page) => page.getByRole("region", { name: "Interview" })

test.describe("registering a lead for interview", () => {
  test("Admissions Staff register a lead and see its S/N, apart from the Admission Number", async ({ page }) => {
    const lead = await newLead()
    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead.id, "Interview"))

    await panel(page).getByRole("button", { name: "Register for interview" }).click()

    const confirmation = panel(page).getByRole("status")
    await expect(confirmation).toHaveText(new RegExp(`^Registered for interview\\. The S/N is \\d+ for ${thisYear + 1}\\.$`))
    const serial = (await confirmation.textContent())!.match(/S\/N is (\d+)/)![1]
    await expect(panel(page).getByLabel("Interview S/N")).toHaveText(serial)
    await expect(panel(page)).toContainText(`It is not the Admission Number, which stays ${lead.admissionNumber}.`)
    await expect(panel(page).getByRole("button", { name: "Register for interview" })).toHaveCount(0)

    // It stays after a reload, and the history shows it.
    await page.reload()
    await expect(panel(page).getByLabel("Interview S/N")).toHaveText(serial)
    await openLeadHistoryAsSuperAdmin(page, lead.id)
    await expect(page.getByText("registered the applicant for interview")).toBeVisible()
  })
})
