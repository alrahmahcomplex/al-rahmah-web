import { randomInt } from "node:crypto"

import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { scheduleFollowUp } from "@/lib/services/follow-ups"
import { createLead, getLead } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, signedIn } from "../tests/support/db"
import { ADMISSIONS } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Edit mode on the Applicants table (#820): a student with no interview yet,
// two cells changed, checked, saved and still there after a reload; and an
// assignee and a new follow-up date with its reason (#821). How it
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

test("Assignee and Follow-up change with a reason, by someone who may change nothing else", async ({ page }) => {
  const day = (days: number) => tanzaniaToday(new Date(Date.now() + days * 24 * 60 * 60 * 1000))
  const head = await createThrowawayStaff(["leads.view", "leads.assign", "follow_ups.record"])
  const secretary = await createThrowawayStaff(["leads.view"])
  await asSystem((sql) => sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, secretary.roleId]))
  const name = `Planner ${letters(8)} Amina`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "Edit Parent", relationship: "Mother", phone: `06${String(randomInt(0, 1e8)).padStart(8, "0")}` } },
    student: { fullName: name, className: "STD 4", enrollmentYear: year, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  // Tomorrow, moved to today, which every month's calendar shows as it opens.
  expect((await scheduleFollowUp(await signedIn(head), id, { dueOn: day(1) })).ok).toBe(true)
  const cell = (key: string) => page.locator(`tr[data-row="${id}"] [data-cell="${key}"]`)
  const editor = (label: string) => page.getByRole("dialog", { name: new RegExp(`^${label} of ${name},`, "i") })

  await signInOnce(page, head.email, head.password)
  await page.goto(`/staff/applicants?year=${year}&q=${encodeURIComponent(name)}`)
  await expect(cell("due")).toContainText("Later")
  await page.getByRole("button", { name: "Edit the table" }).click()
  await expect(page.getByRole("columnheader", { name: /Class/ })).toContainText("You can’t edit this column")
  await expect(cell("class")).not.toHaveAttribute("data-ed")
  await cell("assignee").click()
  await editor("Assignee").getByRole("button", { name: secretary.name, exact: true }).click()
  await expect(cell("assignee")).toContainText(secretary.name)
  await cell("followup").click()
  if (day(1).slice(0, 7) !== today.slice(0, 7)) await editor("Follow-up").getByRole("button", { name: /previous month/i }).click()
  await editor("Follow-up").locator(`button[data-day="${today}"]`).click()

  await page.getByRole("region", { name: "Changes not saved" }).getByRole("button", { name: "Save changes" }).click()
  const check = page.getByRole("dialog", { name: "Check your 2 changes" })
  await expect(check).toContainText(new RegExp(`Assignee\\s*Not assigned\\s*to\\s*${secretary.name}`))
  const save = check.getByRole("button", { name: "Save 2 changes" })
  await check.getByRole("textbox", { name: "Reason" }).fill("no")
  await expect(save).toBeDisabled()
  await check.getByRole("textbox", { name: "Reason" }).fill("The family can come today.")
  await save.click()
  await expect(page.getByText("2 changes saved.", { exact: true })).toBeVisible({ timeout: 15_000 })

  await page.reload()
  await expect(cell("assignee")).toContainText(secretary.name)
  await expect(cell("due")).toContainText("Today")
  const plans = await asSystem(async (sql) => (await sql.query("select due_on::text, change_reason from public.follow_ups where lead_id = $1 order by created_at", [id])).rows)
  expect(plans).toEqual([
    { due_on: day(1), change_reason: null },
    { due_on: today, change_reason: "The family can come today." },
  ])
})
