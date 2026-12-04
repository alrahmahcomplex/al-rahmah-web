import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { asSystem } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN, type FixtureStaff } from "../tests/support/fixtures"
import { axeProblems } from "./axe"
import { signInOnce } from "./log-in"

// The Applicants screen (prototype D7FoCbSoow7QWMMDAf1MVf v5, the standard
// list page), as staff use it, against the seeded leads. The six "... Fixture"
// leads are all in 2027 and no other test makes one, so a search for
// "Fixture" in 2027 finds exactly them. A search from elsewhere comes in the
// address (?q=) and opens the year its matches are in.

const YEAR = 2027
const BARAKA = "1ead0000-0000-4000-8000-000000000002"

async function signIn(page: Page, person: FixtureStaff | typeof SUPER_ADMIN) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const search = (page: Page) => page.getByRole("searchbox", { name: /Search the \d{4} applicants/ })
const list = (page: Page) => page.getByRole("table", { name: `Applicants for ${YEAR}` })
const rows = (page: Page) => list(page).getByRole("row").filter({ has: page.getByRole("cell") })

test.describe("the Applicants screen", () => {
  test("opens from the staff navigation, for Admissions Staff and Accountants alike", async ({ page }) => {
    for (const person of [ADMISSIONS, ACCOUNTANT]) {
      await page.context().clearCookies()
      await signIn(page, person)
      await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Applicants" }).click()
      await expect(page).toHaveURL(/\/staff\/applicants$/)
      await expect(page.getByRole("heading", { name: "Applicants", level: 1 })).toBeVisible()
      await expect(page.getByRole("combobox", { name: "Enrollment year" })).toBeVisible()
    }
  })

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

  test("searches as staff type, filters by status and by column, and sorts by name", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants?year=${YEAR}`)
    await search(page).pressSequentially("fixtu")
    await expect(rows(page)).toHaveCount(6)
    await expect(page.getByText("Showing 1–6 of 6 matching applicants")).toBeVisible()
    await expect(page).toHaveURL(/q=fixtu/)

    // Student sorts A to Z.
    await page.getByRole("button", { name: "Sort by Student, A to Z" }).click()
    const names = await rows(page).locator("th .iv-name").allTextContents()
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))

    // The Filter menu: Status takes several.
    await page.getByRole("button", { name: "Filter", exact: true }).click()
    const statuses = page.getByRole("group", { name: "Status", exact: true })
    await statuses.getByRole("button", { name: "Visited" }).click()
    await statuses.getByRole("button", { name: "Declined" }).click()
    await page.getByRole("button", { name: "Done" }).click()
    await expect(page.getByText("Filtered by Visited, Declined")).toBeVisible()
    for (const status of await rows(page).locator("td:nth-child(4)").allTextContents()) expect(["Visited", "Declined"]).toContain(status)
    await page.getByRole("button", { name: "Clear filters" }).first().click()
    await expect(page.getByText(/Filtered by/)).toHaveCount(0)

    // The Class heading filters with the class chips; the Class box agrees.
    await page.getByRole("button", { name: "Filter by Class" }).click()
    await page.getByRole("group", { name: "Class" }).getByRole("button", { name: "STD 3" }).click()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("button", { name: "Class: STD 3" })).toBeVisible()
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText("Baraka Fixture")
    await page.getByRole("button", { name: "Clear filters" }).first().click()

    // The Student heading filters with the tick-box value list: unticking one name leaves the others.
    await page.getByRole("button", { name: "Filter by Student" }).click()
    await page.getByRole("group", { name: "Student values" }).getByRole("checkbox", { name: "Baraka Fixture" }).click()
    await page.getByRole("button", { name: "Done" }).click()
    await expect(page.getByText("Filtered by Student: all but Baraka Fixture")).toBeVisible()
    await expect(rows(page)).toHaveCount(5)
    await expect(rows(page).filter({ hasText: "Baraka Fixture" })).toHaveCount(0)

    // Nothing matching keeps the headings, with the empty state under them.
    await search(page).fill("Nobody Fixture Here")
    await expect(page.getByText(`No one matching “Nobody Fixture Here” is on the ${YEAR} list with these filters.`)).toBeVisible()
    await expect(list(page).getByRole("columnheader", { name: /Assignee/ })).toBeAttached()
  })

  test("a row opens with Enter, the sheet shows the next step, and closing it puts focus back on the row", async ({ page }) => {
    await signIn(page, ACCOUNTANT)
    await page.goto("/staff/applicants?q=ADMSN-90002")

    const row = page.getByRole("row", { name: /Baraka Fixture/ })
    await row.focus()
    await page.keyboard.press("Enter")
    const sheet = page.getByRole("dialog", { name: "Baraka Fixture" })
    await expect(sheet.getByText(/^Next step: .+\.$/)).toBeVisible()
    const said = (await sheet.getByText(/^Next step: .+\.$/).textContent())!.replace(/^Next step: (.+)\.$/, "$1")
    await expect(sheet.getByRole("heading", { name: "School fee" })).toBeVisible()
    await expect(sheet.getByRole("link", { name: "Record payment" })).toHaveAttribute(
      "href",
      `/staff/applicants/${BARAKA}?tab=school-fee#lead-school-fee`,
    )

    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await expect(row).toBeFocused()
    // The row's Next step column says what the sheet said (#415).
    await expect(row.getByRole("cell", { name: said, exact: true })).toBeVisible()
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

  test("someone who may assign picks one of the staff they manage, and the Assignee column shows them", async ({ page }) => {
    // The Super Admin manages everyone and holds every permission.
    await asSystem((sql) => sql.query("delete from public.applicant_assignees where lead_id = $1", [BARAKA]))
    await signIn(page, SUPER_ADMIN)
    await page.goto("/staff/applicants?q=ADMSN-90002")
    const row = page.getByRole("row", { name: /Baraka Fixture/ })
    await expect(row.getByText("Not assigned")).toBeVisible()
    await row.click()
    const sheet = page.getByRole("dialog", { name: "Baraka Fixture" })
    await sheet.getByRole("button", { name: "Assign" }).click()
    await sheet.getByRole("group", { name: "Assign to" }).getByRole("button", { name: ADMISSIONS.name }).click()
    await expect(sheet.getByText(ADMISSIONS.name, { exact: true })).toBeVisible()
    await expect(sheet.getByRole("button", { name: "Change" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(row.getByText(ADMISSIONS.name, { exact: true })).toBeVisible()

    // The Assignee heading shows one person's applicants, or the ones not assigned yet.
    await page.getByRole("button", { name: "Filter by Assignee" }).click()
    await page.getByRole("group", { name: "Assignee" }).getByRole("button", { name: /Not assigned/ }).click()
    await page.keyboard.press("Escape")
    await expect(page.getByText("Filtered by Assignee: Not assigned")).toBeVisible()
    await expect(page.getByText(`No one matching “ADMSN-90002” is on the ${YEAR} list with these filters.`)).toBeVisible()

    // And back to nobody.
    await page.getByRole("button", { name: "Clear filters" }).first().click()
    await row.click()
    await sheet.getByRole("button", { name: "Change" }).click()
    await sheet.getByRole("group", { name: "Assign to" }).getByRole("button", { name: "Not assigned" }).click()
    await expect(sheet.getByRole("button", { name: "Assign" })).toBeVisible()
  })

  test("a Reports count opens its own list, and Clear filters brings back the whole year", async ({ page }) => {
    await signIn(page, MANAGER)
    await page.goto(`/staff/applicants?year=${YEAR}&sibling=not_known`)
    await expect(page.getByText("Filtered by Previous school not known yet")).toBeVisible()
    await page.getByRole("button", { name: "Clear filters" }).first().click()
    await expect(page).toHaveURL(new RegExp(`/staff/applicants\\?year=${YEAR}&rows=\\d+$`))
    await expect(page.getByText(/Filtered by/)).toHaveCount(0)
    await search(page).fill("fixture")
    await expect(rows(page)).toHaveCount(6)
  })

  test("old /staff/leads addresses go to the same place under /staff/applicants", async ({ page, request }) => {
    const moved = await request.get("/staff/leads/1ead0000-0000-4000-8000-000000000005?tab=interview", { maxRedirects: 0 })
    expect(moved.status()).toBe(308)
    expect(moved.headers().location).toBe("/staff/applicants/1ead0000-0000-4000-8000-000000000005?tab=interview")

    await signIn(page, ADMISSIONS)
    await page.goto("/staff/leads")
    await expect(page).toHaveURL(/\/staff\/applicants$/)
    await expect(page.getByRole("heading", { name: "Applicants", level: 1 })).toBeVisible()
  })

  test("someone signed out is sent to sign in", async ({ page }) => {
    await page.goto("/staff/applicants?q=Fixture")
    await expect(page).toHaveURL(/\/auth/)
  })
})

// Axe (@nightly) on the list, a filtered list, the empty state, the side
// sheet and the Import and Export sheets, at desktop and phone widths. Set
// AP_SHOTS to a folder to keep a capture of each, for a PR's evidence.
async function shot(page: Page, file: string) {
  if (process.env.AP_SHOTS) await page.screenshot({ path: `${process.env.AP_SHOTS}/${file}.png`, fullPage: true })
}

for (const width of [1280, 390]) {
  test.describe(`axe at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
    })

    test("the list, a filtered list and the empty state", { tag: "@nightly" }, async ({ page }) => {
      await signIn(page, MANAGER)
      await page.goto(`/staff/applicants?year=${YEAR}`)
      await expect(rows(page).first()).toBeVisible()
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `${width}-list`)

      await page.goto(`/staff/applicants?year=${YEAR}&status=visited`)
      await expect(page.getByText("Filtered by Visited")).toBeVisible()
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `${width}-filtered`)

      await page.goto(`/staff/applicants?year=${YEAR}&q=Nobody+Fixture+Here`)
      await expect(page.getByText(/No one matching/)).toBeVisible()
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `${width}-empty`)
    })

    test("the side sheet and the Import and Export sheets", { tag: "@nightly" }, async ({ page }) => {
      await signIn(page, MANAGER)
      await page.goto("/staff/applicants?q=ADMSN-90002")
      await page.getByRole("row", { name: /Baraka Fixture/ }).click()
      const sheet = page.getByRole("dialog", { name: "Baraka Fixture" })
      await expect(sheet.getByText(/^Next step:/)).toBeVisible()
      expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
      await shot(page, `${width}-sheet`)
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toHaveCount(0)

      for (const [button, name] of [
        ["Export", "Export applicants"],
        ["Import", "Import applicants"],
      ]) {
        await page.getByRole("button", { name: button, exact: true }).click()
        await expect(page.getByRole("dialog", { name })).toBeVisible()
        expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
        await shot(page, `${width}-${button.toLowerCase()}`)
        await page.keyboard.press("Escape")
        await expect(page.getByRole("dialog")).toHaveCount(0)
      }
    })
  })
}
