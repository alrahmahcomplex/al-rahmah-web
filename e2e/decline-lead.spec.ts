import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { chooseOption } from "./kit-parts"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { chooseMore, moreActions } from "./lead-page"
import { signInOnce } from "./log-in"

// Declining a lead from the lead screen (#97). Each test declines a lead of
// its own; the seeded ones are only read.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A walk-in lead of the test's own: Visited.
async function newLead() {
  const name = `Decline ${randomUUID().slice(0, 6)}`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Decline Parent", relationship: "Mother", phone: `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: name, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return { id: created.data.leadId, name, admissionNumber: created.data.admissionNumber }
}

test.describe("declining a lead", () => {
  test("Admissions Staff decline with Other, explained, after confirming, and the banner tells the story", async ({ page }) => {
    const lead = await newLead()
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${lead.id}`)

    await chooseMore(page, "Decline")
    const dialog = page.getByRole("dialog", { name: `Decline ${lead.name}`, exact: true })
    await chooseOption(dialog.getByLabel("Reason"), "Other")
    await dialog.getByRole("button", { name: "Continue" }).click()
    await expect(dialog.getByRole("alert")).toHaveText("Write an explanation for Other.")

    await dialog.getByLabel("Explanation").fill("The family is moving to Arusha.")
    await dialog.getByRole("button", { name: "Continue" }).click()

    const confirm = page.getByRole("dialog", { name: `Decline ${lead.name}?`, exact: true })
    await expect(confirm).toContainText("This application becomes read-only. Bringing it back needs a Manager's approval.")
    await expect(confirm).toContainText(lead.admissionNumber)
    await expect(confirm).toContainText("Other")
    await expect(confirm).toContainText("The family is moving to Arusha.")
    await confirm.getByRole("button", { name: "Decline application" }).click()

    const banner = page.getByRole("region", { name: "This application is Declined" })
    await expect(banner).toContainText("Other")
    await expect(banner).toContainText("The family is moving to Arusha.")
    await expect(banner).toContainText(ADMISSIONS.name)
    await expect(banner).toContainText("Visited")
    expect(await moreActions(page)).not.toContain("Decline")
    await expect(page.getByRole("button", { name: "Edit student" })).toHaveCount(0)

    await openLeadHistoryAsSuperAdmin(page)
    await expect(page.getByText("declined the application").first()).toBeVisible()
  })
})
