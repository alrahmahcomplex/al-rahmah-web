import { type Page } from "@playwright/test"

import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"

// The top bar search across the staff app (prototype KiK2z8WYtqW3ujuhKijF5u
// v5), against the seeded data. Only the seeded leads are named "... Fixture"
// (e2e/applicants.spec.ts), six of them.

test.use({ viewport: { width: 1280, height: 800 } })

async function open(page: Page, person: FixtureStaff, path = "/staff") {
  await signInOnce(page, person.email, person.password)
  await page.goto(path)
  await expect(page.locator('[data-shell="new"][data-live]')).toBeVisible()
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible()
}

const box = (page: Page) => page.getByRole("combobox", { name: "Search the staff app" })
const results = (page: Page) => page.getByRole("listbox", { name: "Search results" })
const group = (page: Page, name: string) => results(page).getByRole("group", { name, exact: true })
// The search runs on the server after a pause; with the sidebar's pages
// prefetching beside it on a busy test server, the first answer can take seconds.
const ANSWER = { timeout: 20_000 }

test.describe("the top bar search", () => {

  test("shows only the areas the person may open", async ({ page }) => {
    // The Manager manages Admissions Staff: Staff and roles shows their people.
    await open(page, MANAGER)
    await box(page).fill("test admissions")
    await expect(group(page, "Staff and roles").getByRole("option", { name: /Test Admissions/ })).toBeVisible(ANSWER)

    // Admissions Staff manage nobody, so there is no Staff and roles group for them.
    await page.context().clearCookies()
    await open(page, ADMISSIONS)
    await box(page).fill("test admissions")
    await expect(page.locator(".kit-sr").getByText("Nothing matches “test admissions”.")).toBeVisible(ANSWER)
    await expect(group(page, "Staff and roles")).toHaveCount(0)
  })
})
