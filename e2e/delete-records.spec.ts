import { randomInt, randomUUID } from "node:crypto"

import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER } from "../tests/support/fixtures"
import { moreActions } from "./lead-page"
import { signInOnce } from "./log-in"
import { signInAsSuperAdmin } from "./super-admin"

// Delete records (#648): the delete sheet from a student's More menu and from
// a Promo code's sheet. Each test deletes a record of its own.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function newLead() {
  const name = `Delete ${randomUUID().slice(0, 6)}`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Delete Parent", relationship: "Mother", phone: `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: name, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return { id: created.data.leadId, name, admissionNumber: created.data.admissionNumber }
}

test.describe("deleting a record", () => {
  test("the Super Admin deletes a student after giving a reason and typing the name, and Audit keeps one line", async ({ page }) => {
    const lead = await newLead()
    await signInAsSuperAdmin(page)
    await page.goto(`/staff/applicants/${lead.id}`)

    await page.getByRole("button", { name: "More actions", exact: true }).click()
    await page.getByRole("button", { name: "Delete", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: /for good\?$/ })
    await expect(sheet).toContainText("This can’t be undone.")
    await expect(sheet).toContainText(lead.admissionNumber)
    await expect(sheet.getByRole("heading", { name: "What is deleted" })).toBeVisible()

    // Mistakes show only when Delete for good is pressed.
    const deleteForGood = page.getByRole("button", { name: "Delete for good" })
    await deleteForGood.click()
    await expect(sheet.getByText("Write the reason.")).toBeVisible()
    await sheet.getByLabel("Reason").fill("Entered twice")
    await sheet.getByLabel("Type the student’s name to confirm").fill("someone else")
    await deleteForGood.click()
    await expect(sheet.getByText(/^Type the name as it shows: /)).toBeVisible()

    // Case and spacing don't matter.
    await sheet.getByLabel("Type the student’s name to confirm").fill(`  ${lead.name.toLowerCase()} `)
    await deleteForGood.click()

    await expect(page.getByText(/ is deleted\.$/)).toBeVisible()
    await expect(page).toHaveURL(/\/staff\/applicants$/)

    // An address saved before the standard table: it opens as a search.
    await page.goto(`/staff/audit?record=${lead.admissionNumber}`)
    const line = page.getByRole("row").filter({ hasText: "Student record deleted" })
    await expect(line).toHaveCount(1)
    await expect(line).toContainText(`${lead.name} · deleted`)
  })

  test("staff without Delete records see no Delete", async ({ page }) => {
    const lead = await newLead()
    await signInOnce(page, MANAGER.email, MANAGER.password)
    await page.goto(`/staff/applicants/${lead.id}`)
    expect(await moreActions(page)).not.toContain("Delete")
  })
})
