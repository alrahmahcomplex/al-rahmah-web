

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { dayFirst } from "./kit-parts"

import { formatDate, tanzaniaToday } from "@/lib/school-calendar"

import { asSystem } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Recording the visit of an Applied family on the lead screen, as the front
// desk does when they arrive.

const today = tanzaniaToday()

// The seeded Applied lead kept for this test, Imani Arrival.
const SEEDED_APPLIED = { id: "1ead0000-0000-4000-8000-000000000047", number: "90047", name: "Imani Arrival" }

function dayBefore(date: string, days = 1) {
  const moved = new Date(`${date}T00:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() - days)
  return moved.toISOString().slice(0, 10)
}

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

function detail(page: Page, term: string) {
  return page.getByRole("region", { name: "Student" }).locator("dt", { hasText: term }).locator("xpath=following-sibling::dd[1]")
}

test.describe("recording the visit of an Applied family", () => {
  // Puts the seeded lead back to Applied, so the test can run again without a
  // database reset.
  test.beforeEach(async () => {
    await asSystem((sql) =>
      sql.query("update public.leads set status = 'Applied', visit_date = null where id = $1", [SEEDED_APPLIED.id]),
    )
  })

  test("staff find the seeded Applied lead by its number on Home and record the visit", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await page.goto("/staff")
    const bar = page.getByRole("search", { name: "Check in a family" })
    await bar.getByLabel("Admission Number").fill(SEEDED_APPLIED.number)
    await bar.getByRole("button", { name: "Find the family" }).click()

    await expect(page).toHaveURL(new RegExp(`/staff/applicants/${SEEDED_APPLIED.id}$`))
    await expect(page.getByRole("heading", { name: SEEDED_APPLIED.name, level: 1 })).toBeVisible()
    await expect(detail(page, "Status")).toHaveText("Applied")
    await expect(detail(page, "Visit date")).toHaveText("Not visited yet")
    await page.getByRole("button", { name: "Record visit" }).click()
    const form = page.getByRole("form", { name: "Record visit" })
    const visitDate = form.getByLabel("Visited")
    // Today, unless the family came earlier.
    await expect(visitDate).toHaveValue(dayFirst(today))

    await visitDate.fill(dayBefore(today))
    await form.getByRole("button", { name: "Record visit" }).click()

    await expect(page.getByRole("status").filter({ hasText: "Visit recorded" })).toHaveText(
      "Visit recorded. The applicant is now Visited.",
    )
    await expect(detail(page, "Status")).toHaveText("Visited")
    await expect(detail(page, "Visit date")).toHaveText(formatDate(dayBefore(today)))
    // Nothing is left to record, and the date can now be corrected instead.
    await expect(page.getByRole("button", { name: "Record visit" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Correct Visit date" })).toBeVisible()

    // The move stays after a reload.
    await page.reload()
    await expect(detail(page, "Status")).toHaveText("Visited")
    await expect(page.getByRole("button", { name: "Record visit" })).toHaveCount(0)
  })
})
