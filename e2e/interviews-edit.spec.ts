import { randomInt } from "node:crypto"

import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadInterviews, registerForInterview } from "@/lib/services/interviews"
import { saveLeadCells } from "@/lib/services/lead-cells"
import { createLead, getLead } from "@/lib/services/leads"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Edit mode on the Interviews table (#799): a few cells changed, kept over a
// reload, then saved while a colleague has changed one of them meanwhile. That
// cell is refused with who changed it and stays a change; the others save.

const today = tanzaniaToday()
const year = Number(today.slice(0, 4)) + 1
const letters = (count: number) => Array.from({ length: count }, () => String.fromCharCode(97 + randomInt(26))).join("")

async function registeredLead(studentName: string) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "Edit Parent", relationship: "Mother", phone: `06${String(randomInt(0, 1e8)).padStart(8, "0")}` } },
    student: { fullName: studentName, className: "STD 4", enrollmentYear: year, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return { leadId: created.data.leadId, interviewId: registered.data.interviewId, name: studentName }
}

test("changes wait over a reload; Save keeps a colleague's newer value and saves the rest", async ({ page }) => {
  const tag = letters(8)
  const a = await registeredLead(`Edit ${tag} Amina`)
  const b = await registeredLead(`Edit ${tag} Baraka`)
  const cell = (row: { interviewId: string }, key: string) => page.locator(`tr[data-row="${row.interviewId}"] [data-cell="${key}"]`)
  const pop = (label: string, row: { name: string }) => page.getByRole("dialog", { name: new RegExp(`^${label} of ${row.name},`, "i") })

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/interviews?year=${year}&q=${tag}`)
  await expect(page.locator("tr[data-row]")).toHaveCount(2)
  await page.getByRole("button", { name: "Edit the table" }).click()

  await cell(a, "class").click()
  await pop("Class", a).getByRole("button", { name: "STD 5", exact: true }).click()
  await cell(b, "result").click()
  await pop("Result", b).getByRole("button", { name: "Passed", exact: true }).click()
  // A first result brings the interview date with it, and the score is asked for.
  await expect(cell(b, "score")).toContainText("Add the score.")
  await cell(b, "score").click()
  await page.getByRole("textbox", { name: new RegExp(`^Score of ${b.name},`, "i") }).fill("75")
  await page.keyboard.press("Enter")
  const bar = page.getByRole("region", { name: "Changes not saved" })
  await expect(bar).toContainText("4 changes")

  await page.reload()
  await expect(bar).toContainText("4 changes")
  await expect(cell(a, "class")).toContainText("STD 5")

  // A colleague moves A to STD 3 meanwhile.
  const other = await saveLeadCells(await signedIn(MANAGER), a.leadId, a.interviewId, [{ field: "class_name", from: "STD 4", to: "STD 3" }])
  if (!other.ok || other.data.cells.some((each) => each.outcome !== "saved")) throw new Error(`colleague's change failed: ${JSON.stringify(other)}`)

  await bar.getByRole("button", { name: "Save" }).click()
  const check = page.getByRole("dialog", { name: "Check your 4 changes" })
  await expect(check).toContainText(b.name, { ignoreCase: true })
  await check.getByRole("button", { name: "Save 4 changes" }).click()

  await expect(page.getByText("3 changes saved. 1 refused.")).toBeVisible({ timeout: 15_000 })
  await expect(cell(a, "class")).toContainText(/TEST M\. changed this at \d{2}:\d{2}\. It now says STD 3\./)
  await expect(bar).toContainText("1 change")
  await expect(bar.getByRole("button", { name: "Save" })).toBeDisabled()

  const lead = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!lead.ok) throw new Error(lead.error)
  expect(lead.data.className).toBe("STD 3")
  const interviews = await getLeadInterviews(await signedIn(ADMISSIONS), b.leadId)
  if (!interviews.ok) throw new Error(interviews.error)
  expect(interviews.data[0]).toMatchObject({ id: b.interviewId, result: "Passed", score: 75, interviewDate: today })

  // Changed again, the refused cell starts from the colleague's value and saves.
  await cell(a, "class").click()
  await pop("Class", a).getByRole("button", { name: "STD 6", exact: true }).click()
  await bar.getByRole("button", { name: "Save" }).click()
  const again = page.getByRole("dialog", { name: "Check your 1 change" })
  await expect(again).toContainText(/Class\s*STD 3\s*to\s*STD 6/)
  await again.getByRole("button", { name: "Save 1 change" }).click()
  await expect(page.getByText("1 change saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(bar).toHaveCount(0)
  const moved = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!moved.ok) throw new Error(moved.error)
  expect(moved.data.className).toBe("STD 6")
})
