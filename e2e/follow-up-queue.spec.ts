import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { chooseOption } from "./kit-parts"

import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"

import { asSystem, secretClient } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { axeProblems } from "./axe"
import { signInOnce } from "./log-in"

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

const made: string[] = []

test.afterAll(async () => {
  if (made.length === 0) return
  await asSystem((sql) =>
    sql.query(
      "update public.leads set closure = 'Archived', closure_reason = 'Duplicate record' where id = any($1) and closure is null",
      [made],
    ),
  )
})

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A lead with an open follow-up on `dueOn`, planted as the database owner
// because the screen only plans dates from today on.
async function leadDueOn(dueOn: string, note: string | null = null) {
  const phone = `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
  const studentName = `Queue ${randomUUID().slice(0, 6)}`
  const created = await createLead(secretClient(), {
    guardian: { contact: { fullName: "Mwanaisha Queue", relationship: "Mother", phone } },
    student: { fullName: studentName, className: "STD 6", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  made.push(created.data.leadId)
  await asSystem((sql) =>
    sql.query("insert into public.follow_ups (lead_id, due_on, note) values ($1, $2, $3)", [created.data.leadId, dueOn, note]),
  )
  return { id: created.data.leadId, studentName, phone: `+255${phone.slice(1)}` }
}

const overdueList = (page: Page) => page.getByRole("list", { name: "Overdue follow-ups" })
const laterList = (page: Page) => page.getByRole("list", { name: "Later" })

test("recording a contact from a queue row moves the row to Upcoming", async ({ page }) => {
  const lead = await leadDueOn(addDays(today, -1500))
  await signIn(page, ADMISSIONS)
  await page.goto("/staff/follow-ups")

  await overdueList(page).getByRole("link", { name: lead.studentName }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/applicants/${lead.id}\\?tab=follow-ups#lead-follow-ups$`))

  const panel = page.getByRole("region", { name: "Follow-ups" })
  await panel.getByRole("button", { name: "Record follow-up" }).click()
  const record = page.getByRole("dialog", { name: "Record follow-up" })
  await record.getByLabel("Comment").fill("The mother asked us to call after the holiday.")
  await chooseOption(record.getByLabel("Contact method"), "SMS")
  await record.getByLabel("Next follow-up date").fill(addDays(today, 2))
  await record.getByRole("button", { name: "Record follow-up" }).click()
  await expect(panel.getByRole("status")).toHaveText(`Follow-up recorded. Next follow-up on ${formatDate(addDays(today, 2))}.`)

  await page.goto("/staff/follow-ups")
  await expect(overdueList(page)).not.toContainText(lead.studentName)

  // Upcoming may run to several pages; the row is on one of them.
  for (let upcoming = 1; ; upcoming++) {
    await page.goto(`/staff/follow-ups?upcoming=${upcoming}`)
    // Wait for the page itself, not its loading skeleton, before counting.
    await expect(laterList(page)).toBeVisible()
    const row = laterList(page).getByRole("listitem").filter({ hasText: lead.studentName })
    if ((await row.count()) > 0) {
      await expect(row).toContainText(formatDate(addDays(today, 2)))
      await expect(row).toContainText("Due in 2 days")
      await expect(row).toContainText(`Last contact: SMS on ${formatDate(today)}`)
      break
    }
    await expect(page.getByRole("navigation", { name: "Upcoming pages" }).getByRole("link", { name: "Next page" })).toBeVisible()
  }
})

// Axe may report only the accepted white on orange, at the desktop and the
// phone width (docs/agents/workflow.md, Axe scans).
for (const width of [1280, 390]) {
  test(`axe finds nothing on Follow-ups at ${width}px`, { tag: "@nightly" }, async ({ page }) => {
    await leadDueOn(addDays(today, -1700), "Ask about the uniform.")
    await page.setViewportSize({ width, height: 900 })
    await signIn(page, ADMISSIONS)
    await page.goto("/staff/follow-ups")
    await expect(overdueList(page).getByRole("listitem").first()).toBeVisible()
    expect(await axeProblems(page)).toEqual([])
  })
}
