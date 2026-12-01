import { createHash, randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"

import { addCurrentStudent } from "../tests/support/current-students"
import { asSystem, createThrowawayStaff, secretClient } from "../tests/support/db"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"

// The re-application of a current student (#590, slice C5; prototype Seat Map
// Build 2 v3): a form naming a current student with no parent on file shows
// "Matched by name". Apply gives the student the parent the form sent; Not
// this child makes a new application and the card then links it. Every name
// and number is made up. The students sit in 2041, a year no other spec uses
// and with no Fee schedule, and are withdrawn again when the test ends.

const YEAR = 2041

// A leading 7 keeps it clear of the seeded 700 000 numbers.
const phone = () => `07${String(randomInt(10_000_000, 100_000_000))}`

/** A current student of 2041 FORM 2 with no parent, then an Admission form naming them. */
async function matchedByName() {
  const name = `ZAWADI ${randomUUID().slice(0, 6).toUpperCase()} JUMA`
  const leadId = await asSystem((sql) => addCurrentStudent(sql, YEAR, "FORM 2", { name }))
  const key = randomUUID()
  const sent = await secretClient().rpc("submit_admission_form_child", {
    submission_key: key,
    payload_hash: createHash("sha256").update(key).digest("hex"),
    child_count: 1,
    child_index: 0,
    new_contact: { full_name: "MZAZI WA MAJARIBIO", relationship: "Mother", phone: phone() },
    student_details: { full_name: name, class_name: "FORM 2", enrollment_year: YEAR, day_or_boarding: "Day" },
  })
  if (sent.error || sent.data?.result !== "re_applied") throw new Error(`setup failed: ${sent.error?.message ?? sent.data?.result}`)
  return { leadId, name, reApplicationId: sent.data.re_application_id as string }
}

/** Takes the student off the year again, as undoing an import does. */
async function withdraw(leadId: string) {
  await asSystem(async (sql) => {
    await sql.query("select set_config('app.current_student_path', 'withdraw', true)")
    await sql.query(
      `update public.leads set current_student_withdrawn = true, status = 'Declined', declined_reason = 'Other',
         declined_explanation = 'Test student withdrawn', declined_at = now(), status_before_decline = 'Interviewed'
       where id = $1`,
      [leadId],
    )
  })
}

const card = (page: Page) => page.getByRole("region", { name: "Matched by name" })
const comparison = (page: Page) => page.getByRole("table", { name: "Compared with the application" })
const row = (page: Page, field: string) => comparison(page).getByRole("row", { name: new RegExp(`^${field}`) })

test.describe("a re-application matched by name", () => {
  test("Apply gives the student the parent the form sent, and Not this child is then gone", async ({ page }) => {
    const mine = await matchedByName()
    try {
      const editor = await createThrowawayStaff(["leads.view", "leads.edit"])
      await signInOnce(page, editor.email, editor.password)
      await page.goto(`/staff/re-applications/${mine.reApplicationId}`)

      await expect(card(page)).toContainText("The student had no parent on file, so the form was matched by full name, class and year.")
      await expect(card(page).getByRole("button", { name: "Not this child" })).toBeVisible()

      await row(page, "Phone").getByRole("button", { name: "Apply Phone" }).click()
      await expect(row(page, "Phone")).toContainText("Matches now")
      await expect(row(page, "Parent or guardian")).toContainText("Matches now")
      await expect(row(page, "Relationship(?! details)")).toContainText("Matches now")
      // The form is this child's now: no Not this child.
      await expect(card(page).getByRole("button")).toHaveCount(0)
    } finally {
      await withdraw(mine.leadId)
    }
  })

  test("Not this child makes a new application, which the card then links, and nothing more can be applied", async ({ page }) => {
    const mine = await matchedByName()
    try {
      const editor = await createThrowawayStaff(["leads.view", "leads.edit"])
      await signInOnce(page, editor.email, editor.password)
      await page.goto(`/staff/re-applications/${mine.reApplicationId}`)

      await card(page).getByRole("button", { name: "Not this child" }).click()
      const link = card(page).getByRole("link", { name: /^ADMSN-\d{5}$/ })
      await expect(link).toBeVisible()
      await expect(card(page)).toContainText(/New application: ADMSN-\d{5}/)
      await expect(comparison(page).getByRole("button", { name: /^Apply/ })).toHaveCount(0)
      await expect(page.getByRole("main")).toContainText(`Reviewed by ${editor.name}`)

      const number = (await link.textContent())!
      await link.click()
      await expect(page).toHaveURL(/\/staff\/applicants\/[0-9a-f-]{36}$/)
      await expect(page.getByRole("main")).toContainText(number)
      await expect(page.getByRole("main")).toContainText(mine.name)
    } finally {
      await withdraw(mine.leadId)
    }
  })

  test("staff who may only view see the card without Not this child", async ({ page }) => {
    const mine = await matchedByName()
    try {
      const viewer = await createThrowawayStaff(["leads.view"])
      await signInOnce(page, viewer.email, viewer.password)
      await page.goto(`/staff/re-applications/${mine.reApplicationId}`)
      await expect(card(page)).toContainText("matched by full name, class and year")
      await expect(card(page).getByRole("button")).toHaveCount(0)
    } finally {
      await withdraw(mine.leadId)
    }
  })
})
