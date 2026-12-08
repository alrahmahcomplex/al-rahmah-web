import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// The Applicants screen (prototype D7FoCbSoow7QWMMDAf1MVf v5, the standard
// list page), as staff use it, against the seeded leads. The six "... Fixture"
// leads are all in 2027 and no other test makes one, so a search for
// "Fixture" in 2027 finds exactly them. A search from elsewhere comes in the
// address (?q=) and opens the year its matches are in.

const YEAR = 2027

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const search = (page: Page) => page.getByRole("searchbox", { name: /Search the \d{4} applicants/ })
const list = (page: Page) => page.getByRole("table", { name: `Applicants for ${YEAR}` })
const rows = (page: Page) => list(page).getByRole("row").filter({ has: page.getByRole("cell") })

test.describe("the Applicants screen", () => {
  test("a search from elsewhere opens its year, closed applicants marked, and a row opens the sheet then the full record", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await page.goto("/staff/applicants?q=admsn-90005")
    await expect(search(page)).toHaveValue("admsn-90005")
    await expect(rows(page)).toHaveCount(1)
    const hamisi = rows(page).first()
    for (const text of ["ADMSN-90005", "STD 5", "Visited", "Archived"]) await expect(hamisi).toContainText(text)

    await hamisi.click()
    const sheet = page.getByRole("dialog", { name: "Hamisi Fixture" })
    await expect(sheet.getByRole("heading", { name: "Student" })).toBeVisible()
    // A closed applicant has no next step, and Admissions Staff don't assign.
    await expect(sheet.getByText(/^Next step:/)).toHaveCount(0)
    await expect(sheet.getByRole("button", { name: "Assign" })).toHaveCount(0)
    await expect(page).toHaveURL(/open=1ead0000-0000-4000-8000-000000000005/)

    // The full record's round Back returns to the same list.
    await sheet.getByRole("link", { name: "Open full record" }).click()
    await expect(page.getByRole("heading", { name: "Hamisi Fixture", level: 1 })).toBeVisible()
    await page.getByRole("main").getByRole("link", { name: "Back", exact: true }).click()
    await expect(page).toHaveURL(/\/staff\/applicants\?year=2027&q=admsn-90005/)
    // As it was left: the side sheet open over the list.
    await expect(sheet).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(rows(page)).toHaveCount(1)
  })

  test("Record payment shows only to staff who may record one, and only on an open application", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await page.goto("/staff/applicants?q=ADMSN-90002")
    await page.getByRole("row", { name: /Baraka Fixture/ }).click()
    const baraka = page.getByRole("dialog", { name: "Baraka Fixture" })
    await expect(baraka.getByRole("heading", { name: "School fee" })).toBeVisible()
    await expect(baraka.getByRole("link", { name: "Record payment" })).toHaveCount(0)

    await page.context().clearCookies()
    await signIn(page, ACCOUNTANT)
    await page.goto("/staff/applicants?q=ADMSN-90005")
    await page.getByRole("row", { name: /Hamisi Fixture/ }).click()
    const hamisi = page.getByRole("dialog", { name: "Hamisi Fixture" })
    await expect(hamisi.getByRole("heading", { name: "School fee" })).toBeVisible()
    await expect(hamisi.getByRole("link", { name: "Record payment" })).toHaveCount(0)
  })

  test("someone signed out is sent to sign in", async ({ page }) => {
    await page.goto("/staff/applicants?q=Fixture")
    await expect(page).toHaveURL(/\/auth/)
  })
})
