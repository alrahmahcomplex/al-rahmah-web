import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"

import { moreActions, openLeadTab } from "./lead-page"
import { signInOnce } from "./log-in"

// A closed lead on the lead screen (#96). Reads the seeded leads only:
// ADMSN-90005 Archived, ADMSN-90006 Declined, and ADMSN-90081, an open child
// whose parent is shared with a Declined sister.

const ARCHIVED = "1ead0000-0000-4000-8000-000000000005"

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const WORK_ACTIONS = [
  "Edit student",
  "Edit parent or guardian",
  "Record visit",
  "Separate from this Family",
  "Confirm match",
  "Register for interview",
]

test.describe("a closed lead", () => {
  test("shows the banner, hides the work actions and offers Request reopening", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${ARCHIVED}`)

    const banner = page.getByRole("region", { name: "This application is Archived" })
    await expect(banner).toContainText("read-only")
    // The banner stands in for the Next step.
    await expect(page.getByRole("region", { name: "Next step" })).toHaveCount(0)
    for (const name of WORK_ACTIONS) await expect(page.getByRole("button", { name })).toHaveCount(0)
    await openLeadTab(page, "Interview")
    await expect(page.getByRole("region", { name: "Interview" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Register for interview" })).toHaveCount(0)
    await openLeadTab(page, "Overview")
    expect(await moreActions(page)).toEqual(["Request reopening"])

    await banner.getByRole("link", { name: "Request reopening" }).click()
    await expect(page).toHaveURL(new RegExp(`/staff/applicants/${ARCHIVED}/reopen\\?source=lead$`))
    await expect(page.getByRole("heading", { name: "Hamisi Fixture" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Request reopening" })).toBeVisible()
  })
})
