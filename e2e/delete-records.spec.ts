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

    await page.goto(`/staff/audit?record=${lead.admissionNumber}`)
    const line = page.getByRole("row", { name: /^Student record deleted, / })
    await expect(line).toHaveCount(1)
    await expect(line).toContainText(`${lead.name} · deleted`)
    await expect(line).toContainText(lead.admissionNumber)
  })

  test("a Promo code's sheet swaps to the delete view, and Cancel goes back to the code", async ({ page }) => {
    const code = `DEL${randomInt(100_000, 1_000_000)}`
    const made = await (await signedIn(MANAGER)).rpc("create_promo_code", { name: "Delete test", code, amount: 5000, ends_on: null, note: null })
    if (made.error) throw new Error(`setup failed: ${made.error.message}`)
    await signInAsSuperAdmin(page)
    await page.goto("/staff/promo-codes")
    await page.getByRole("row", { name: `Open ${code}` }).click()

    const sheet = page.getByRole("dialog")
    await sheet.getByRole("button", { name: "Delete code" }).click()
    await expect(sheet).toContainText(`Delete Promo code ${code} for good?`)
    await expect(sheet).toContainText("To stop new students using it, End it instead.")
    await sheet.getByRole("button", { name: "Cancel" }).click()
    await expect(sheet.getByRole("button", { name: "Delete code" })).toBeVisible()

    await sheet.getByRole("button", { name: "Delete code" }).click()
    await sheet.getByLabel("Reason").fill("Made by mistake")
    await sheet.getByLabel(`Type ${code} to confirm`).fill(code)
    await page.getByRole("button", { name: "Delete for good" }).click()

    await expect(page.getByText(`Promo code ${code} is deleted.`)).toBeVisible()
    await expect(page.getByRole("row", { name: `Open ${code}` })).toHaveCount(0)
  })

  test("staff without Delete records see no Delete", async ({ page }) => {
    const lead = await newLead()
    await signInOnce(page, MANAGER.email, MANAGER.password)
    await page.goto(`/staff/applicants/${lead.id}`)
    expect(await moreActions(page)).not.toContain("Delete")
  })
})
