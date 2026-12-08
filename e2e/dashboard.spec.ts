import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { currentAdmissionYear, formatDate } from "@/lib/school-calendar"

import { createThrowawayStaff } from "../tests/support/db"
import { MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { chooseOption } from "./kit-parts"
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

test("a role without reports.view is refused the Reports page, however much else it reads", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "payments.view", "academic_years.manage"])
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)

  await page.goto("/staff/reports")
  await expect(page.getByRole("heading", { name: "Not available to your role" })).toBeVisible()
  await expect(page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Reports" })).toHaveCount(0)
})

test("staff without payments.view see the dashboard without Seats by class", async ({ page }) => {
  const person = await createThrowawayStaff(["leads.view", "reports.view"])
  await signIn(page, person)

  await expect(visitedPanel(page)).toBeVisible()
  await expect(seatsPanel(page)).toHaveCount(0)
})
