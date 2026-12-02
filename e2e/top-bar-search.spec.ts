import { type Page } from "@playwright/test"

import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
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
const hint = (page: Page) => page.getByRole("search").locator(".kit-keyhint")
// A group's result rows, without its "Show N more" and "Open in …" (both options too).
const students = (page: Page) => group(page, "Applicants").getByRole("option", { name: /Fixture/ })
// The search runs on the server after a pause; with the sidebar's pages
// prefetching beside it on a busy test server, the first answer can take seconds.
const ANSWER = { timeout: 20_000 }

test.describe("the top bar search", () => {
  test("opens nothing on a click, and its results with the first letter, grouped by page", async ({ page }) => {
    await open(page, ADMISSIONS)
    await expect(box(page)).toHaveAttribute("aria-keyshortcuts", "Shift+S")
    await expect(box(page)).toHaveAttribute("placeholder", "Search a student, an agent code, or something else")
    await expect(hint(page)).toBeVisible()

    await box(page).click()
    await expect(hint(page)).toBeHidden()
    await expect(box(page)).toHaveAttribute("aria-expanded", "false")
    await expect(results(page)).toHaveCount(0)

    await box(page).fill("fixture")
    await expect(box(page)).toHaveAttribute("aria-expanded", "true")
    const applicants = group(page, "Applicants")
    await expect(applicants.getByText("Applicants · 6")).toBeVisible(ANSWER)
    await expect(students(page)).toHaveCount(3)
    await applicants.getByRole("option", { name: "Show 3 more" }).click()
    await expect(students(page)).toHaveCount(6)
    // The click kept the box's focus.
    await expect(box(page)).toBeFocused()
  })

  test("leaving the box keeps the words and closes the results; coming back opens them; another page empties it", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("fixture")
    await expect(group(page, "Applicants")).toBeVisible(ANSWER)

    await page.getByRole("main").click({ position: { x: 5, y: 5 } })
    await expect(results(page)).toHaveCount(0)
    await expect(box(page)).toHaveValue("fixture")
    await expect(hint(page)).toBeHidden()

    await box(page).click()
    await expect(group(page, "Applicants")).toBeVisible()

    await page.getByRole("main").click({ position: { x: 5, y: 5 } })
    await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Follow-ups" }).click()
    await expect(page).toHaveURL(/\/staff\/follow-ups$/)
    await expect(box(page)).toHaveValue("")
    await expect(hint(page)).toBeVisible()

    // An empty box gets its hint back when left.
    await box(page).click()
    await expect(hint(page)).toBeHidden()
    await page.getByRole("main").click({ position: { x: 5, y: 5 } })
    await expect(hint(page)).toBeVisible()
  })

  test("arrows move, Enter opens the first row when nothing was moved to, and the box empties", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("fixture")
    const first = students(page).first()
    await expect(first).toHaveAttribute("aria-selected", "true", ANSWER)
    await expect(box(page)).toHaveAttribute("aria-activedescendant", (await first.getAttribute("id"))!)

    await box(page).press("ArrowDown")
    const second = students(page).nth(1)
    await expect(second).toHaveAttribute("aria-selected", "true")
    await expect(box(page)).toHaveAttribute("aria-activedescendant", (await second.getAttribute("id"))!)
    await box(page).press("ArrowUp")
    await expect(first).toHaveAttribute("aria-selected", "true")

    await box(page).press("Enter")
    await expect(page).toHaveURL(/\/staff\/applicants\/[0-9a-f-]{36}$/)
    await expect(page.getByRole("main").getByRole("heading", { level: 1, name: /Fixture$/ })).toBeVisible()
    await expect(box(page)).toHaveValue("")
  })

  test("the arrows reach Show N more and Open in, and Enter uses them", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("fixture")
    await expect(students(page).first()).toHaveAttribute("aria-selected", "true", ANSWER)
    const more = group(page, "Applicants").getByRole("option", { name: "Show 3 more" })
    for (let i = 0; i < 3; i++) await box(page).press("ArrowDown")
    await expect(more).toHaveAttribute("aria-selected", "true")
    await expect(box(page)).toHaveAttribute("aria-activedescendant", (await more.getAttribute("id"))!)

    // Enter opens the group; the arrows stay on the first row it showed.
    await box(page).press("Enter")
    await expect(students(page)).toHaveCount(6)
    await expect(students(page).nth(3)).toHaveAttribute("aria-selected", "true")

    const openIn = group(page, "Applicants").getByRole("option", { name: "Open in Applicants" })
    for (let i = 0; i < 3; i++) await box(page).press("ArrowDown")
    await expect(openIn).toHaveAttribute("aria-selected", "true")
    await box(page).press("Enter")
    await expect(page).toHaveURL(/\/staff\/applicants\?q=fixture$/)
    await expect(box(page)).toHaveValue("")
  })

  test("while the next words are searched, the results wait and Enter opens nothing", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("baraka fixture")
    await expect(students(page).filter({ hasText: "Baraka Fixture" })).toBeVisible(ANSWER)

    // The next search's answer is held back.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let holding = false
    await page.route("**/staff", async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
        holding = true
        await held
      }
      await route.continue().catch(() => {})
    })
    await box(page).fill("neema fixture")
    await expect.poll(() => holding, ANSWER).toBe(true)
    await expect(page.locator(".kit-sr").getByText("Searching…")).toBeVisible()
    await expect(students(page)).toHaveCount(0)
    await box(page).press("Enter")
    await expect(page).toHaveURL(/\/staff$/)

    release()
    await expect(students(page).filter({ hasText: "Neema Fixture" })).toBeVisible(ANSWER)
    await expect(students(page).filter({ hasText: "Baraka Fixture" })).toHaveCount(0)
    await page.unrouteAll({ behavior: "ignoreErrors" })
  })

  test("Esc clears the words, then leaves the box", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("fixture")
    await expect(results(page)).toBeVisible(ANSWER)
    await box(page).press("Escape")
    await expect(box(page)).toHaveValue("")
    await expect(results(page)).toHaveCount(0)
    await expect(box(page)).toBeFocused()
    await box(page).press("Escape")
    await expect(box(page)).not.toBeFocused()
  })

  test("says when nothing matches, with the kit's empty state", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("zzqxwv")
    const panel = page.locator(".kit-sr")
    await expect(panel.getByText("Nothing matches “zzqxwv”.")).toBeVisible(ANSWER)
    await expect(panel.getByText("Check the spelling, or try part of a name or a code.")).toBeVisible()
    await expect(panel.locator('[data-illustration="search"]')).toHaveCount(1)
  })

  test("Shift+S comes to the box only when no text box has the focus, and never with Ctrl, Meta or Alt", async ({ page }) => {
    await open(page, ADMISSIONS, "/staff/interviews")
    await page.getByRole("main").getByRole("heading", { level: 1 }).click()
    await page.keyboard.press("Control+Shift+S")
    await expect(box(page)).not.toBeFocused()
    await page.keyboard.press("Alt+Shift+S")
    await expect(box(page)).not.toBeFocused()
    await page.keyboard.press("Shift+S")
    await expect(box(page)).toBeFocused()
    // The shortcut does not type into the box.
    await expect(box(page)).toHaveValue("")

    // In the page's own search, Shift+S types a capital S.
    const own = page.getByRole("main").getByRole("searchbox")
    await own.click()
    await page.keyboard.press("Shift+S")
    await expect(own).toHaveValue("S")
    await expect(own).toBeFocused()
  })

  test("Open in Applicants takes the words to the page's own search", async ({ page }) => {
    await open(page, ADMISSIONS)
    await box(page).fill("Fixture")
    await group(page, "Applicants").getByRole("option", { name: "Open in Applicants" }).click(ANSWER)
    await expect(page).toHaveURL(/\/staff\/applicants\?q=Fixture$/)
    await expect(page.getByRole("searchbox", { name: /Search the \d{4} applicants/ })).toHaveValue("Fixture")
    await expect(box(page)).toHaveValue("")
  })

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

  test("opens a fee band at its place, puts the page you are on first, and offers the pages themselves", async ({ page }) => {
    await open(page, ACCOUNTANT, "/staff/seats")
    // The seeded 2027 has an STD 6 stream (supabase/seeds/90_fees.sql). On Seats, Seats comes first.
    await box(page).fill("std 6")
    await expect(results(page).getByRole("group").first()).toHaveAccessibleName("Seats", ANSWER)
    await group(page, "Fee schedule").getByRole("option").first().click()
    await expect(page).toHaveURL(/\/staff\/fees\/\d{4}#fee-primary_upper$/)
    await expect(page.locator("#fee-primary_upper")).toBeInViewport()

    await box(page).fill("seat")
    await expect(group(page, "Pages").getByRole("option", { name: /Seats/ })).toBeVisible(ANSWER)
  })
})
