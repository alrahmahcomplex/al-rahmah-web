import { randomInt } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { createLead } from "@/lib/services/leads"
import { tanzaniaToday } from "@/lib/school-calendar"

import { createThrowawayStaff, signedIn } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// The school split at the desk (part 6c, #621): check-in offers a brother or
// sister in the other school by name and class, a Yes needs no fee read, and
// the save works the fee out across both schools; the top bar search finds
// only the viewer's school.

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

test.describe("a brother or sister in the other school", () => {

  test("the top bar search finds only the students in the viewer's school", async ({ page }) => {
    const token = `ZZ${letters(6)}`
    const admissions = await signedIn(ADMISSIONS)
    for (const className of ["STD 4", "FORM 2"] as const) {
      const created = await createLead(admissions, {
        guardian: { contact: { fullName: `MARIAMU ${token}`, relationship: "Mother", phone: phone() } },
        student: { fullName: `${className === "STD 4" ? "ASHA" : "BARAKA"} ${token}`, className, enrollmentYear: Number(tanzaniaToday().slice(0, 4)) + 1, dayOrBoarding: "Day" },
        start: { kind: "walk-in", visitDate: tanzaniaToday() },
      })
      if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
    }
    const primary = await createThrowawayStaff(["leads.view", "school.primary"])
    await signIn(page, primary)
    const box = page.getByRole("combobox", { name: "Search the staff app" })
    await box.fill(token)
    const applicants = page.getByRole("listbox", { name: "Search results" }).getByRole("group", { name: "Applicants", exact: true })
    await expect(applicants.getByRole("option", { name: new RegExp(`ASHA ${token}`, "i") })).toBeVisible({ timeout: 20_000 })
    await expect(applicants.getByRole("option", { name: new RegExp(`BARAKA ${token}`, "i") })).toHaveCount(0)
  })
})
