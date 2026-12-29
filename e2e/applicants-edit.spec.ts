import { randomInt } from "node:crypto"

import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead, getLead } from "@/lib/services/leads"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Edit mode on the Applicants table (#820): a student with no interview yet,
// two cells changed, checked, saved and still there after a reload. How it
// treats a colleague's change, refusals and leaving is Interviews' own mode,
// covered by interviews-edit.spec.ts.

const today = tanzaniaToday()
const year = Number(today.slice(0, 4)) + 1
const letters = (count: number) => Array.from({ length: count }, () => String.fromCharCode(97 + randomInt(26))).join("")

test("Class and Gender change in the table, wait for the Save check, and are saved", async ({ page }) => {
  const name = `Roster ${letters(8)} Amina`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "Edit Parent", relationship: "Mother", phone: `06${String(randomInt(0, 1e8)).padStart(8, "0")}` } },
    student: { fullName: name, className: "STD 4", enrollmentYear: year, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  const cell = (key: string) => page.locator(`tr[data-row="${id}"] [data-cell="${key}"]`)
  const pick = async (label: string, key: string, option: string) => {
    await cell(key).click()
    await page.getByRole("dialog", { name: new RegExp(`^${label} of ${name},`, "i") }).getByRole("button", { name: option, exact: true }).click()
    await expect(cell(key)).toContainText(option)
  }

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  // Gender is hidden at first; the sort in the address shows it for this visit.
  await page.goto(`/staff/applicants?year=${year}&q=${encodeURIComponent(name)}&sort=gender&dir=asc`)
  await expect(page.locator("tr[data-row]")).toHaveCount(1)
  await page.getByRole("button", { name: "Edit the table" }).click()
  await pick("Class", "class", "STD 5")
  await pick("Gender", "gender", "Girl")

  const bar = page.getByRole("region", { name: "Changes not saved" })
  await bar.getByRole("button", { name: "Save changes" }).click()
  const check = page.getByRole("dialog", { name: "Check your 2 changes" })
  await expect(check).toContainText(/Class\s*STD 4\s*to\s*STD 5/)
  await expect(check).toContainText(/Gender\s*Not given\s*to\s*Girl/)
  await check.getByRole("button", { name: "Save 2 changes" }).click()
  await expect(page.getByText("2 changes saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(bar).toHaveCount(0)

  await page.reload()
  await expect(cell("class")).toContainText("STD 5")
  await expect(cell("gender")).toContainText("Girl")
  const lead = await getLead(await signedIn(ADMISSIONS), id)
  if (!lead.ok) throw new Error(lead.error)
  expect(lead.data.className).toBe("STD 5")
})
