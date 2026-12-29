import { randomInt, randomUUID } from "node:crypto"

import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { getLeadFee } from "@/lib/services/lead-fees"
import { createLead, getLead } from "@/lib/services/leads"
import { recordPayment } from "@/lib/services/school-fee-payments"

import { signedIn } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Edit mode on the Enrollments table (#827): a student paid in full, a dearer
// class that would end the enrolment is red and holds Save back, a cheaper one
// is checked, saved and still there after a reload. How edit mode treats a
// colleague's change and leaving is shared, covered by interviews-edit.spec.ts.

const today = tanzaniaToday()
const letters = (count: number) => Array.from({ length: count }, () => String.fromCharCode(97 + randomInt(26))).join("")

async function paidInFull(name: string) {
  const admissions = await signedIn(ADMISSIONS)
  const accountant = await signedIn(ACCOUNTANT)
  const created = await createLead(admissions, {
    guardian: { contact: { fullName: "Edit Parent", relationship: "Mother", phone: `06${String(randomInt(0, 1e8)).padStart(8, "0")}` } },
    // 2027 is the seeded year with a Fee schedule and streams.
    student: { fullName: name, className: "STD 2", enrollmentYear: 2027, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  const registered = await registerForInterview(admissions, id)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const recorded = await recordInterviewResult(admissions, registered.data.interviewId, { interviewDate: today, result: "Passed", score: 80 })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  const fee = await getLeadFee(accountant, id)
  if (!fee.ok || !("schoolFee" in fee.data)) throw new Error(`no School fee: ${JSON.stringify(fee)}`)
  const paid = await recordPayment(accountant, id, { type: "full_payment", amount: fee.data.schoolFee, paidOn: today }, randomUUID())
  if (!paid.ok) throw new Error(`payment failed: ${JSON.stringify(paid.error)}`)
  return id
}

test("a class that would end the enrolment can't be saved; a cheaper one is", async ({ page }) => {
  const name = `Enrolled ${letters(8)} Amina`
  const id = await paidInFull(name)
  const cell = (key: string) => page.locator(`tr[data-row="${id}"] [data-cell="${key}"]`)
  const pickClass = async (option: string) => {
    await cell("class").click()
    await page.getByRole("dialog", { name: new RegExp(`^Class of ${name},`, "i") }).getByRole("button", { name: option, exact: true }).click()
    await expect(cell("class")).toContainText(option)
  }

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/enrollments?year=2027&q=${encodeURIComponent(name)}`)
  await expect(cell("status")).toContainText("Enrolled")
  await page.getByRole("button", { name: "Edit the table" }).click()

  const bar = page.getByRole("region", { name: "Changes not saved" })
  await pickClass("STD 5")
  await expect(cell("class")).toContainText("This class ends the enrolment. Change it on the record.")
  await expect(bar.getByRole("button", { name: "Save changes" })).toBeDisabled()

  await pickClass("KG 2")
  await expect(bar.getByRole("button", { name: "Save changes" })).toBeEnabled()
  await bar.getByRole("button", { name: "Save changes" }).click()
  const check = page.getByRole("dialog", { name: "Check your 1 change" })
  await expect(check).toContainText(/Class\s*STD 2\s*to\s*KG 2/)
  await check.getByRole("button", { name: "Save 1 change" }).click()
  await expect(page.getByText("1 change saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(bar).toHaveCount(0)

  await page.reload()
  await expect(cell("class")).toContainText("KG 2")
  await expect(cell("status")).toContainText("Enrolled")
  const lead = await getLead(await signedIn(ADMISSIONS), id)
  if (!lead.ok) throw new Error(lead.error)
  expect([lead.data.className, lead.data.status]).toEqual(["KG 2", "Enrolled"])
})
