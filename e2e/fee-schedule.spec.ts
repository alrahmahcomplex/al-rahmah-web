import { randomInt } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { saveFeeAmounts } from "@/lib/services/fees"

import { inRolledBackTransaction, signedIn } from "../tests/support/db"
import { ACCOUNTANT, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// The Fee schedule screen, as the Accountant and the Admissions Manager use
// it. The Accountant's test creates a year of its own, far from the seeded
// 2027, so reruns never meet an earlier run's schedule.

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

async function unusedYear(): Promise<number> {
  return inRolledBackTransaction(async (sql) => {
    for (;;) {
      const year = randomInt(2100, 3000)
      const taken = await sql.query("select 1 from public.fee_schedules where enrollment_year = $1", [year])
      if (taken.rowCount === 0) return year
    }
  })
}

test.describe("the Fee schedule", () => {
  test("the Accountant creates a year's schedule, and a split that isn't 100% is refused first", async ({ page }) => {
    const year = await unusedYear()
    await signIn(page, ACCOUNTANT)
    await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Fee schedule" }).click()
    await expect(page.getByRole("heading", { name: "Fee schedule", exact: true })).toBeVisible()

    const newSchedule = page.getByRole("form", { name: "New schedule" })
    await newSchedule.getByLabel("Enrollment year").fill(String(year))
    await newSchedule.getByRole("button", { name: "Open year" }).click()
    await expect(page).toHaveURL(new RegExp(`/staff/fees/${year}$`))
    await expect(page.getByText(`No fee schedule for ${year} yet.`)).toBeVisible()

    const form = page.getByRole("form", { name: `Fee schedule ${year}` })
    const fees: [string, string, string][] = [
      ["Nursery", "1,100,000", "3,000,000"],
      ["Primary STD 1 to STD 4", "2,000,000", "3,000,000"],
      ["Primary STD 5 to STD 7", "2,100,000", "3,300,000"],
      ["Secondary", "2,800,000", "4,300,000"],
    ]
    for (const [band, day, boarding] of fees) {
      await form.getByRole("textbox", { name: `${band} Day`, exact: true }).fill(day)
      await form.getByRole("textbox", { name: `${band} Boarding`, exact: true }).fill(boarding)
    }
    await form.getByRole("textbox", { name: "First Due date", exact: true }).fill(`${year - 1}-11-01`)
    await form.getByRole("textbox", { name: "Second Due date", exact: true }).fill(`${year}-04-01`)
    await form.getByRole("textbox", { name: "Third Due date", exact: true }).fill(`${year}-06-01`)
    await form.getByLabel("Minimum Initial deposit").fill("300000")
    await form.getByRole("textbox", { name: "Pre-Form One Day", exact: true }).fill("450000")
    await form.getByRole("textbox", { name: "Pre-Form One Boarding", exact: true }).fill("580000")

    // 40 + 40 + 30 is 110%.
    await form.getByRole("textbox", { name: "Third Share", exact: true }).fill("30")
    await form.getByRole("button", { name: "Create schedule" }).click()
    await expect(form.getByRole("alert")).toContainText("The three instalment shares must add up to 100%.")
    await expect(form.getByRole("textbox", { name: "Third Share", exact: true })).toHaveAttribute("aria-invalid", "true")

    await form.getByRole("textbox", { name: "Third Share", exact: true }).fill("20")
    await form.getByRole("button", { name: "Create schedule" }).click()
    await expect(page.getByRole("status")).toHaveText(`The ${year} Fee schedule is saved.`)

    const annual = page.getByRole("region", { name: "Annual school fees" })
    await expect(annual.getByRole("row", { name: /Secondary/ })).toContainText("2,800,000")
    await expect(annual.getByRole("row", { name: /Secondary/ })).toContainText("4,300,000")
    await expect(page.getByRole("region", { name: "Instalments" }).getByRole("row", { name: /Third/ })).toContainText("20%")
    await expect(page.getByRole("button", { name: "Edit amounts" })).toBeVisible()

    // The new year is listed.
    await page.getByRole("link", { name: "All years" }).click()
    await expect(page.getByRole("list", { name: "Enrollment years" }).getByRole("link", { name: new RegExp(`^${year}`) })).toBeVisible()
  })

  test("the Admissions Manager reads the 2027 amounts but can't change them", async ({ page }) => {
    await signIn(page, MANAGER)
    await page.goto("/staff/fees/2027")

    await expect(page.getByRole("heading", { name: "Fee schedule 2027" })).toBeVisible()
    const annual = page.getByRole("region", { name: "Annual school fees" })
    await expect(annual.getByRole("row", { name: /Nursery/ })).toContainText("1,100,000")
    await expect(annual.getByRole("row", { name: /Nursery/ })).toContainText("3,000,000")
    await expect(page.getByRole("button", { name: "Edit amounts" })).toHaveCount(0)
    await expect(page.getByRole("form")).toHaveCount(0)

    await page.goto("/staff/fees")
    await expect(page.getByRole("form", { name: "New schedule" })).toHaveCount(0)
  })

  test("the Admissions Manager sets the Academic-year start, with no seats to set, and a date outside January is refused", async ({
    page,
  }) => {
    // A year of its own, created by the Accountant, so reruns start empty.
    const year = await unusedYear()
    const created = await saveFeeAmounts(await signedIn(ACCOUNTANT), year, {
      bands: {
        nursery: { day: 1_100_000, boarding: 3_000_000 },
        primary_lower: { day: 2_000_000, boarding: 3_000_000 },
        primary_upper: { day: 2_100_000, boarding: 3_300_000 },
        secondary: { day: 2_800_000, boarding: 4_300_000 },
      },
      split: { first: 40, second: 40, third: 20 },
      dueDates: { first: `${year - 1}-11-01`, second: `${year}-04-01`, third: `${year}-06-01` },
      minimumDeposit: 300_000,
      preFormOne: { day: 450_000, boarding: 580_000 },
    })
    expect(created.ok).toBe(true)

    await signIn(page, MANAGER)
    await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Fee schedule" }).click()
    await expect(page.getByRole("heading", { name: "Fee schedule", exact: true })).toBeVisible()
    await page.goto(`/staff/fees/${year}`)

    // Seats are set per stream on the Seats screen (#449), not here.
    const section = page.getByRole("region", { name: "Academic year" })
    await expect(section.getByText("Not set yet")).toBeVisible()
    await expect(section.getByRole("table")).toHaveCount(0)

    await section.getByRole("button", { name: "Edit start" }).click()
    const form = page.getByRole("form", { name: `Academic year ${year}` })
    await expect(form.getByLabel("STD 1 Day seats")).toHaveCount(0)

    // February is outside January.
    await form.getByLabel("Academic-year start").fill(`${year}-02-01`)
    await form.getByRole("button", { name: "Save" }).click()
    await expect(form.getByRole("alert")).toContainText(`Choose an Academic-year start in January ${year}.`)
    await expect(form.getByLabel("Academic-year start")).toHaveAttribute("aria-invalid", "true")

    await form.getByLabel("Academic-year start").fill(`${year}-01-11`)
    await form.getByRole("button", { name: "Save" }).click()
    await expect(section.getByRole("status")).toHaveText("Start saved.")

    await expect(section.getByText(`11 Jan ${year}`)).toBeVisible()
  })

  test("the Accountant reads the 2027 start but can't change it", async ({ page }) => {
    await signIn(page, ACCOUNTANT)
    await page.goto("/staff/fees/2027")

    const section = page.getByRole("region", { name: "Academic year" })
    await expect(section.getByText("11 Jan 2027")).toBeVisible()
    await expect(section.getByRole("button", { name: "Edit start" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Edit amounts" })).toBeVisible()
  })
})
