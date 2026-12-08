import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { chooseOption, dayFirst } from "./kit-parts"

import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { scheduleFollowUp } from "@/lib/services/follow-ups"
import { createLead } from "@/lib/services/leads"

import { secretClient, signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// The Follow-ups panel on the lead screen: scheduling, changing the date with
// a reason (#90), recording a contact (#91), and who sees the actions.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

async function newLead() {
  const created = await createLead(secretClient(), {
    guardian: {
      contact: { fullName: "Follow-up Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 6)}`, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

const panel = (page: Page) => page.getByRole("region", { name: "Follow-ups" })

test.describe("the Follow-ups panel", () => {
  test("Admissions Staff schedule a follow-up, then change its date with a reason that shows in history", async ({ page }) => {
    const lead = await newLead()
    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead, "Follow-ups"))

    await expect(panel(page)).toContainText("No follow-up scheduled.")
    await panel(page).getByRole("button", { name: "Schedule follow-up" }).click()

    const schedule = page.getByRole("dialog", { name: "Schedule follow-up" })
    // The date starts at tomorrow.
    await expect(schedule.getByLabel("Follow-up date")).toHaveValue(dayFirst(addDays(today, 1)))
    await schedule.getByLabel("Note (optional)").fill("Ask whether they need the school bus.")
    await schedule.getByRole("button", { name: "Schedule follow-up" }).click()

    await expect(panel(page).getByRole("status")).toHaveText(`Follow-up scheduled for ${formatDate(addDays(today, 1))}.`)
    await expect(panel(page).getByLabel("Follow-up date")).toHaveText(formatDate(addDays(today, 1)))
    await expect(panel(page)).toContainText("Due tomorrow")
    await expect(panel(page)).toContainText("Ask whether they need the school bus.")
    await expect(panel(page).getByRole("button", { name: "Schedule follow-up" })).toHaveCount(0)

    await panel(page).getByRole("button", { name: "Change date" }).click()
    const change = page.getByRole("dialog", { name: "Change date" })
    await change.getByLabel("New date").fill(addDays(today, 5))
    await change.getByLabel("Reason").fill("The parent is travelling.")
    await change.getByRole("button", { name: "Change date" }).click()

    await expect(panel(page).getByRole("status")).toHaveText(`Follow-up moved to ${formatDate(addDays(today, 5))}.`)
    await expect(panel(page).getByLabel("Follow-up date")).toHaveText(formatDate(addDays(today, 5)))
    // The note carries over, and the earlier date stays with its reason.
    await expect(panel(page)).toContainText("Ask whether they need the school bus.")
    await expect(panel(page)).toContainText(`${formatDate(addDays(today, 1))} moved to ${formatDate(addDays(today, 5))}`)
    await expect(panel(page)).toContainText("Reason: The parent is travelling.")

    await openLeadHistoryAsSuperAdmin(page, lead)
    const history = page.getByRole("list", { name: "History" })
    await expect(history.getByText("changed the follow-up date")).toBeVisible()
    await expect(history).toContainText(`Follow-up date: ${formatDate(addDays(today, 1))} → ${formatDate(addDays(today, 5))}`)
    await expect(history).toContainText("Reason for the change: The parent is travelling.")
    await expect(history.getByText("scheduled a follow-up")).toBeVisible()
  })

  test("Admissions Staff record a contact, which completes the follow-up and plans the next", async ({ page }) => {
    const lead = await newLead()
    const planned = await scheduleFollowUp(await signedIn(MANAGER), lead, { dueOn: today, note: "Ask about the bus." })
    if (!planned.ok) throw new Error("schedule failed")
    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead, "Follow-ups"))

    await panel(page).getByRole("button", { name: "Record follow-up" }).click()
    const record = page.getByRole("dialog", { name: "Record follow-up" })
    await expect(record).toContainText("What was discussed. Keep it to what admissions needs.")
    // Who made the contact starts at the signed-in staff member, the next
    // date at a week ahead.
    await expect(record.getByLabel("Made the contact")).toHaveText(`By${ADMISSIONS.name}`)
    await expect(record.getByLabel("Next follow-up date")).toHaveValue(dayFirst(addDays(today, 7)))
    await record.getByLabel("Comment").fill("The mother will bring the report card on Monday.")
    await chooseOption(record.getByLabel("Contact method"), "WhatsApp")
    await record.getByRole("button", { name: "Record follow-up" }).click()

    await expect(panel(page).getByRole("status")).toHaveText(`Follow-up recorded. Next follow-up on ${formatDate(addDays(today, 7))}.`)
    await expect(panel(page).getByLabel("Follow-up date")).toHaveText(formatDate(addDays(today, 7)))
    const contacts = panel(page).getByRole("list", { name: "Contacts" })
    await expect(contacts).toContainText(`WhatsApp by ${ADMISSIONS.name}`)
    await expect(contacts).toContainText("The mother will bring the report card on Monday.")
    await expect(contacts).toContainText(`Next follow-up: ${formatDate(addDays(today, 7))}`)
    await expect(contacts).not.toContainText("Unplanned")

    await openLeadHistoryAsSuperAdmin(page, lead)
    const history = page.getByRole("list", { name: "History" })
    await expect(history.getByText("recorded a follow-up")).toBeVisible()
    await expect(history).toContainText(`Made the contact: ${ADMISSIONS.name}`)
    await expect(history).toContainText("Contact method: WhatsApp")
    await expect(history).toContainText("Comment: The mother will bring the report card on Monday.")
  })
})
