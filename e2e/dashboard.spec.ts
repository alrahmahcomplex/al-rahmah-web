import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { currentAdmissionYear, defaultSeatsYear, formatDate, tanzaniaToday } from "@/lib/school-calendar"

import { createThrowawayStaff } from "../tests/support/db"
import { MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { chooseOption } from "./kit-parts"
import { signInAsSuperAdmin } from "./super-admin"
import { signInOnce } from "./log-in"

// The dashboard on the Reports page (/staff/reports since #226). Counts are
// read for Enrollment year 2031,
// the dashboard's own fixtures (supabase/seeds/95_dashboard.sql), so other
// tests' leads never shift them.

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto("/staff/reports")
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible()
}

const visitedPanel = (page: Page) => page.getByRole("region", { name: "Visited applicants" })

async function choose(page: Page, select: string, option: string) {
  await chooseOption(page.getByRole("combobox", { name: select, exact: true }), option)
}

const admissionYear = currentAdmissionYear()
const defaultPeriod = `All time · Enrollment year ${admissionYear}`
const resetLabel = `Show all time for ${admissionYear}`

test("the Visited applicants tile opens on All time for the current admission year, with All years selectable", async ({ page }) => {
  await signIn(page, MANAGER)

  const panel = visitedPanel(page)
  await expect(panel).toBeVisible()
  await expect(panel.getByTestId("visited-period")).toHaveText(defaultPeriod)
  await expect(panel.getByTestId("visited-count")).toHaveText(/^\d[\d,]*$/)
  await expect(panel.getByRole("link", { name: resetLabel })).toHaveCount(0)

  await panel.getByRole("button", { name: "Filter Visited applicants" }).click()
  await choose(page, "Enrollment year", "All years")
  await expect(page).toHaveURL(/[?&]visited_year=all/)
  await expect(panel.getByTestId("visited-period")).toHaveText("All time · All years")
  await page.keyboard.press("Escape")
  await page.reload()
  await expect(panel.getByTestId("visited-period")).toHaveText("All time · All years")

  await panel.getByRole("link", { name: resetLabel }).click()
  await expect(page).toHaveURL(/\/staff\/reports$/)
  await expect(panel.getByTestId("visited-period")).toHaveText(defaultPeriod)
})

test("filters chosen from the filter icon go into the address, survive a reload and clear in one click", async ({ page }) => {
  await signIn(page, MANAGER)
  const panel = visitedPanel(page)

  await panel.getByRole("button", { name: "Filter Visited applicants" }).click()
  await choose(page, "Enrollment year", "2031")
  await expect(page).toHaveURL(/[?&]visited_year=2031/)
  await expect(panel.getByTestId("visited-period")).toHaveText("All time · Enrollment year 2031")
  await expect(panel.getByTestId("visited-count")).toHaveText("23")

  // A new period starts on the one containing today.
  await choose(page, "Period", "Week")
  await expect(panel.getByTestId("visited-period")).toHaveText(/^Week of .+ · Enrollment year 2031$/)
  await choose(page, "Period", "Date")
  await expect(panel.getByTestId("visited-period")).toHaveText(`${formatDate(tanzaniaToday())} · Enrollment year 2031`)

  await choose(page, "Period", "Month")
  await choose(page, "Month", "September")
  await choose(page, "Year", "2026")
  await expect(page).toHaveURL(/[?&]visited=month%3A2026-09-01/)
  await expect(panel.getByTestId("visited-period")).toHaveText("September 2026 · Enrollment year 2031")
  await expect(panel.getByTestId("visited-count")).toHaveText("6")

  await page.keyboard.press("Escape")
  await page.reload()
  await expect(panel.getByTestId("visited-period")).toHaveText("September 2026 · Enrollment year 2031")
  await expect(panel.getByTestId("visited-count")).toHaveText("6")

  await panel.getByRole("link", { name: resetLabel }).click()
  await expect(page).toHaveURL(/\/staff\/reports$/)
  await expect(panel.getByTestId("visited-period")).toHaveText(defaultPeriod)
})

test("a shared address opens the same view, with the week named by its Monday", async ({ page }) => {
  await signIn(page, MANAGER)
  // Thursday 24 September 2026.
  await page.goto("/staff/reports?visited=week:2026-09-24&visited_year=2031")

  const panel = visitedPanel(page)
  await expect(panel.getByTestId("visited-period")).toHaveText("Week of 21 Sept 2026 · Enrollment year 2031")
  await expect(panel.getByTestId("visited-count")).toHaveText("4")
})

test("an unreadable address falls back to All time and the current admission year", async ({ page }) => {
  await signIn(page, MANAGER)
  await page.goto("/staff/reports?visited=fortnight:2026-02-30&visited_year=next")

  await expect(visitedPanel(page).getByTestId("visited-period")).toHaveText(defaultPeriod)
})

test("the interview tiles each keep their own filters in the address", async ({ page }) => {
  await signIn(page, MANAGER)
  const interviewed = page.getByRole("region", { name: "Interviewed applicants" })
  const passed = page.getByRole("region", { name: "Passed interviews" })
  const failed = page.getByRole("region", { name: "Failed interviews" })
  for (const [panel, key] of [
    [interviewed, "interviewed"],
    [passed, "passed"],
    [failed, "failed"],
  ] as const) {
    await expect(panel.getByTestId(`${key}-period`)).toHaveText(defaultPeriod)
    await expect(panel.getByTestId(`${key}-count`)).toHaveText(/^\d[\d,]*$/)
  }

  // Three different views side by side, from one shared address.
  await page.goto("/staff/reports?interviewed=week:2026-09-30&interviewed_year=2031&passed=month:2026-09-01&passed_year=2031&failed_year=2031")
  await expect(interviewed.getByTestId("interviewed-period")).toHaveText("Week of 28 Sept 2026 · Enrollment year 2031")
  await expect(interviewed.getByTestId("interviewed-count")).toHaveText("6")
  await expect(passed.getByTestId("passed-period")).toHaveText("September 2026 · Enrollment year 2031")
  await expect(passed.getByTestId("passed-count")).toHaveText("3")
  await expect(failed.getByTestId("failed-period")).toHaveText("All time · Enrollment year 2031")
  await expect(failed.getByTestId("failed-count")).toHaveText("7")

  // Changing the Failed interviews filter leaves the other two alone.
  await failed.getByRole("button", { name: "Filter Failed interviews" }).click()
  await choose(page, "Period", "Year")
  await choose(page, "Year", "2025")
  await expect(page).toHaveURL(/[?&]failed=year%3A2025-01-01/)
  await expect(failed.getByTestId("failed-period")).toHaveText("2025 · Enrollment year 2031")
  await expect(failed.getByTestId("failed-count")).toHaveText("2")
  // The open filter keeps focus inside it, so close it to read the other panels.
  await page.keyboard.press("Escape")
  await expect(interviewed.getByTestId("interviewed-count")).toHaveText("6")
  await expect(passed.getByTestId("passed-count")).toHaveText("3")
})

const enrolledPanel = (page: Page) => page.getByRole("region", { name: "Enrolled students" })

test("the Enrolled students tile keeps its own filters in the address", async ({ page }) => {
  await signIn(page, MANAGER)
  const enrolled = enrolledPanel(page)
  await expect(enrolled.getByTestId("enrolled-period")).toHaveText(defaultPeriod)
  await expect(enrolled.getByTestId("enrolled-count")).toHaveText(/^\d[\d,]*$/)
  await expect(enrolled.getByText("Counted by the date Enrolled was triggered")).toBeVisible()

  // August 2026 for 2031: one paid in full, one Archived; the reverted and
  // Declined leads are left out.
  await page.goto("/staff/reports?enrolled=month:2026-08-01&enrolled_year=2031&visited_year=2031")
  await expect(enrolled.getByTestId("enrolled-period")).toHaveText("August 2026 · Enrollment year 2031")
  await expect(enrolled.getByTestId("enrolled-count")).toHaveText("2")

  await enrolled.getByRole("button", { name: "Filter Enrolled students" }).click()
  await choose(page, "Period", "Year")
  await choose(page, "Year", "2025")
  await expect(page).toHaveURL(/[?&]enrolled=year%3A2025-01-01/)
  await expect(enrolled.getByTestId("enrolled-period")).toHaveText("2025 · Enrollment year 2031")
  await expect(enrolled.getByTestId("enrolled-count")).toHaveText("1")
  // The open filter keeps focus inside it, so close it to read the other panels.
  await page.keyboard.press("Escape")
  await expect(page).toHaveURL(/[?&]visited_year=2031/)
  await expect(visitedPanel(page).getByTestId("visited-count")).toHaveText("23")

  // A lead enrolled on the Academic-year start counts on the start date.
  await page.goto("/staff/reports?enrolled=date:2031-01-08&enrolled_year=2031")
  await expect(enrolled.getByTestId("enrolled-period")).toHaveText(`${formatDate("2031-01-08")} · Enrollment year 2031`)
  await expect(enrolled.getByTestId("enrolled-count")).toHaveText("1")
})

const classesPanel = (page: Page) => page.getByRole("region", { name: "Applicants by enrollment class" })

test("Applicants by enrollment class lists every class in school order, zeros included, with the total", async ({ page }) => {
  await signIn(page, MANAGER)
  await page.goto("/staff/reports?classes_year=2031")

  const panel = classesPanel(page)
  await expect(panel.getByTestId("classes-period")).toHaveText("All time · Enrollment year 2031")
  const classes = await panel.locator("tbody tr td:first-child").allTextContents()
  expect(classes).toEqual(["DAY CARE", "KG 1", "KG 2", "STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7", "FORM 1", "FORM 2", "FORM 3", "FORM 4"])
  await expect(panel.getByTestId("classes-count-STD 1")).toHaveText("3")
  await expect(panel.getByTestId("classes-count-FORM 4")).toHaveText("0")
  await expect(panel.getByTestId("classes-total")).toHaveText("27")
})

test("changing the Applicants by enrollment class filters leaves the Visited applicants tile alone", async ({ page }) => {
  await signIn(page, MANAGER)
  await page.goto("/staff/reports?visited=month:2026-09-01&visited_year=2031")
  const visited = visitedPanel(page)
  const classes = classesPanel(page)
  await expect(visited.getByTestId("visited-count")).toHaveText("6")

  await classes.getByRole("button", { name: "Filter Applicants by enrollment class" }).click()
  await choose(page, "Enrollment year", "2031")
  await expect(page).toHaveURL(/[?&]classes_year=2031/)
  await choose(page, "Period", "Year")
  await choose(page, "Year", "2025")
  await expect(page).toHaveURL(/[?&]classes=year%3A2025-01-01/)
  await expect(classes.getByTestId("classes-period")).toHaveText("2025 · Enrollment year 2031")
  await expect(classes.getByTestId("classes-total")).toHaveText("12")
  await expect(classes.getByTestId("classes-count-DAY CARE")).toHaveText("1")
  // The open filter keeps focus inside it, so close it to read the other panels.
  await page.keyboard.press("Escape")

  await expect(page).toHaveURL(/[?&]visited=month%3A2026-09-01/)
  await expect(visited.getByTestId("visited-period")).toHaveText("September 2026 · Enrollment year 2031")
  await expect(visited.getByTestId("visited-count")).toHaveText("6")

  // A lead created at 00:30 on Monday 28 September counts on that Monday.
  await page.goto("/staff/reports?classes=date:2026-09-28&classes_year=2031")
  await expect(classes.getByTestId("classes-period")).toHaveText("28 Sept 2026 · Enrollment year 2031")
  await expect(classes.getByTestId("classes-total")).toHaveText("1")

  await classes.getByRole("link", { name: resetLabel }).click()
  await expect(page).toHaveURL(/\/staff\/reports$/)
  await expect(classes.getByTestId("classes-period")).toHaveText(defaultPeriod)
})

test("a role that reads leads and payments but lacks reports.view sees no statistics", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "payments.view"])
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)

  await page.goto("/staff/reports")
  await expect(page.getByRole("heading", { name: "Not available to your role" })).toBeVisible()
  await expect(visitedPanel(page)).toHaveCount(0)
  await expect(classesPanel(page)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Dashboard" })).toHaveCount(0)
})

const seatsPanel = (page: Page) => page.getByRole("region", { name: "Seats by class" })
// The cells of the row that starts with `name`: Stream, Takes, Seats, Full,
// First instalment, Deposit, Current students, Empty. Seats are counted in
// streams (#449).
const seatsCells = (page: Page, name: RegExp) => seatsPanel(page).getByRole("row", { name }).getByRole("cell")

test("the Manager sees Seats by class for 2031, counts only, with the link to the Seats screen", async ({ page }) => {
  await signIn(page, MANAGER)
  await page.goto("/staff/reports?seats_year=2031")

  const panel = seatsPanel(page)
  await expect(panel.getByTestId("seats-period")).toHaveText("Now · Enrollment year 2031")

  // A row per stream, then its class's total, the last column Over (#590). STD 2 A is full, and the
  // fourth child holding a Seat priority there waits for a stream.
  await expect(seatsCells(page, /^STD 2 A/)).toHaveText(["STD 2 A", "Mixed", "3", "2", "1", "0", "0", "0", "–"])
  await expect(seatsCells(page, /^STD 2 total/)).toHaveText(["STD 2 total", "1 waiting", "3", "2", "1", "0", "0", "0", "–"])

  // The Declined lead in STD 3 takes no seat: one is free.
  await expect(seatsCells(page, /^STD 3 A/)).toHaveText(["STD 3 A", "Mixed", "3", "1", "1", "0", "0", "1", "–"])

  // No stream, so no seat number: the children holding a Seat priority (an
  // Archived lead among them) are still counted.
  await expect(seatsCells(page, /^STD 4 total/)).toHaveText(["STD 4 total", "", "Seats not set", "3", "0", "0", "0", /Seats not set/, ""])

  await expect(panel).not.toContainText("Takwimu")
  await expect(panel).not.toContainText("ADMSN-")

  const link = panel.getByRole("link", { name: "Open the Seats screen" })
  await expect(link).toHaveAttribute("href", "/staff/seats?year=2031")
  await link.click()
  await expect(page).toHaveURL(/\/staff\/seats\?year=2031$/)
  await expect(page.getByRole("heading", { level: 1, name: "Seats" })).toBeVisible()
  // Seats names the child Reports only counted.
  await expect(page.getByRole("main")).toContainText("Waiting for a stream")
  await expect(page.getByRole("list", { name: "STD 2 streams" }).getByRole("listitem")).toContainText("3 of 3")
})

test("Seats by class opens on the current admission year and keeps a chosen year in the address", async ({ page }) => {
  await signIn(page, MANAGER)
  await page.goto("/staff/reports?visited_year=2031")
  const panel = seatsPanel(page)
  await expect(panel.getByTestId("seats-period")).toHaveText(/^Now · Enrollment year \d{4}$/)
  const opened = Number((await panel.getByTestId("seats-period").textContent())!.slice(-4))

  // The years with a Fee schedule, newest first; the panel opened on the default seats year.
  await panel.getByRole("button", { name: "Filter Seats by class" }).click()
  await page.getByRole("combobox", { name: "Enrollment year", exact: true }).click()
  const years = (await page.getByRole("option").allTextContents()).map(Number)
  expect(years).toContain(2027)
  expect(years).toContain(2031)
  expect(years).toEqual([...years].sort((a, b) => b - a))
  expect(opened).toBe(defaultSeatsYear(years, tanzaniaToday()))
  const other = opened === 2031 ? 2027 : 2031
  await page.getByRole("option", { name: String(other), exact: true }).click()

  await expect(page).toHaveURL(new RegExp(`[?&]seats_year=${other}`))
  await expect(page).toHaveURL(/[?&]visited_year=2031/)
  await expect(panel.getByTestId("seats-period")).toHaveText(`Now · Enrollment year ${other}`)
  // The open filter keeps focus inside it, so close it to read the other panels.
  await page.keyboard.press("Escape")
  await expect(visitedPanel(page).getByTestId("visited-period")).toHaveText("All time · Enrollment year 2031")

  await page.reload()
  await expect(panel.getByTestId("seats-period")).toHaveText(`Now · Enrollment year ${other}`)
})

test("a role holding reports.view finds Reports in the sidebar and opens it (#241)", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "reports.view"])
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
  await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Reports" }).click()
  await expect(page).toHaveURL(/\/staff\/reports$/)
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible()
  await expect(visitedPanel(page)).toBeVisible()
})

test("the Super Admin finds Reports in the sidebar and opens the dashboard (#245)", async ({ page }) => {
  await signInAsSuperAdmin(page)
  await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Reports" }).click()
  await expect(page).toHaveURL(/\/staff\/reports$/)
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible()
  await expect(visitedPanel(page)).toBeVisible()
})

test("a role without reports.view is refused the Reports page, however much else it reads", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "payments.view", "academic_years.manage"])
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)

  await page.goto("/staff/reports")
  await expect(page.getByRole("heading", { name: "Not available to your role" })).toBeVisible()
  await expect(page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Reports" })).toHaveCount(0)
})

test("a Reports reader who does not manage academic years sees Seats by class with the Seats screen link too", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "payments.view", "reports.view"])
  await signIn(page, person)
  await page.goto("/staff/reports?seats_year=2031")
  await expect(seatsCells(page, /^STD 2 total/).nth(1)).toHaveText("1 waiting")
  // Everyone who may view payments opens Seats (#449).
  await expect(seatsPanel(page).getByRole("link", { name: "Open the Seats screen" })).toHaveAttribute("href", "/staff/seats?year=2031")
})

test("staff without payments.view see the dashboard without Seats by class", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "reports.view"])
  await signIn(page, person)

  await expect(visitedPanel(page)).toBeVisible()
  await expect(seatsPanel(page)).toHaveCount(0)
})
