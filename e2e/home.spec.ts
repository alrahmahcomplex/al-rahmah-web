import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { currentAdmissionYear, tanzaniaToday } from "@/lib/school-calendar"

import { createThrowawayStaff } from "../tests/support/db"
import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { axeProblems } from "./axe"
import { signInOnce } from "./log-in"

// Home (#323): Today, Check-in and Register students in one page. The search
// bar finds a family by Admission Number, Register students opens today's
// New Student form until #308, the stat cards show a past day or week and
// Reset brings back today and this week, and old Check-in links land here.

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible()
}
const searchBar = (page: Page) => page.getByRole("search", { name: "Check in a family" })

async function lookUp(page: Page, typed: string) {
  await page.goto("/staff")
  await searchBar(page).getByLabel("Admission Number").fill(typed)
  await searchBar(page).getByRole("button", { name: "Find the family" }).click()
}

test.describe("finding a family from the search bar", () => {

  test("goes to an Archived lead itself, not the reopening hand-off", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await lookUp(page, "ADMSN-90005")
    await expect(page).toHaveURL(/\/staff\/applicants\/1ead0000-0000-4000-8000-000000000005$/)
    await expect(page.getByRole("heading", { name: "Hamisi Fixture", level: 1 })).toBeVisible()
  })
})

test.describe("the chart card", () => {
  const charts = (page: Page) => page.getByRole("region", { name: "Charts" })

  test("the Admission year list switches every chart to the year picked, and a year it does not offer shows the current one", async ({ page }) => {
    const current = String(currentAdmissionYear(tanzaniaToday()))
    const year = charts(page).getByRole("combobox", { name: "Admission year" })
    await signIn(page, MANAGER)
    await page.goto("/staff?year=2100")
    await expect(year).toHaveText(current)

    // The seed has applicants in more than one year, newest first.
    await year.click()
    const other = page.getByRole("option").filter({ hasNotText: current }).first()
    const picked = (await other.textContent())!.trim()
    await other.click()
    await expect(page).toHaveURL(new RegExp(`[?&]year=${picked}`))
    await expect(year).toHaveText(picked)

    await year.click()
    await page.getByRole("option", { name: current }).click()
    await expect(page).not.toHaveURL(/[?&]year=/)
  })

  test("staff who may not see payments get no Seats tab, and a role that sees no school gets No access in the chart's place", async ({ page }) => {
    const leadsOnly = await createThrowawayStaff(["leads.view"])
    await signIn(page, leadsOnly)
    await expect(charts(page).getByRole("tab")).toHaveText(["Sources", "Classes", "Months", "Status"])

    // Home for a role that sees no school shows no numbers at all (#614, prototype v6).
    await page.context().clearCookies()
    const noSchool = await createThrowawayStaff(["payments.view"], { noSchool: true })
    await signIn(page, noSchool)
    await expect(charts(page).getByText("You don’t have access to applicants’ numbers.", { exact: true })).toBeVisible()
    await expect(charts(page).getByRole("tab")).toHaveCount(0)
  })
})

for (const [label, size] of [
  ["a desktop", { width: 1280, height: 800 }],
  ["a phone", { width: 390, height: 844 }],
] as const) {
  test(`axe finds nothing but the accepted findings on Home at ${label}`, { tag: "@nightly" }, async ({ page }) => {
    // The page, then each other chart tab: five scans.
    test.slow()
    await page.setViewportSize(size)
    await signIn(page, MANAGER)
    expect(await axeProblems(page)).toEqual([])
    const charts = page.getByRole("region", { name: "Charts" })
    for (const name of ["Classes", "Months", "Status", "Seats"]) {
      await charts.getByRole("tab", { name }).click()
      await expect(charts.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true")
      expect(await axeProblems(page, ".hm-chart"), `the ${name} tab`).toEqual([])
    }
  })
}
