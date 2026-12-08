import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { recordInterviewResult, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"

import { asSystem, signedIn } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { claimInterviewYear, type InterviewYearClaim } from "../tests/support/interview-years"
import { axeProblems } from "./axe"
import { signInOnce } from "./log-in"

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A lead of the test's own in `year`, registered for interview with no result
// and its fee Not Paid; `passed` records Passed and marks the fee Paid.
async function ownLead(year: number, { passed = false, className = "STD 4" }: { passed?: boolean; className?: "STD 4" | "KG 1" } = {}) {
  const today = tanzaniaToday()
  const studentName = `Listed ${randomUUID().slice(0, 6)} Pupil`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "List Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: studentName, className, enrollmentYear: Number(today.slice(0, 4)) + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const leadId = created.data.leadId
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [leadId, year]))
  const registered = await registerForInterview(await signedIn(ADMISSIONS), leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const interviewId = registered.data.interviewId
  if (passed) {
    const recorded = await recordInterviewResult(await signedIn(ADMISSIONS), interviewId, { interviewDate: today, result: "Passed", score: 70 })
    if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
    const paid = await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")
    if (!paid.ok) throw new Error(`fee failed: ${paid.error}`)
  }
  return { leadId, studentName, admissionNumber: created.data.admissionNumber, serialNumber: registered.data.serialNumber }
}

const search = (page: Page) => page.getByRole("searchbox", { name: /Search the \d{4} interviews/ })
const yearList = (page: Page, year: number) => page.getByRole("table", { name: `Interviews for ${year}` })
const listRows = (page: Page, year: number) => yearList(page, year).getByRole("row").filter({ has: page.getByRole("cell") })
const sheet = (page: Page) => page.getByRole("dialog")

test.describe("the Interviews screen", () => {
  let claim: InterviewYearClaim
  test.beforeAll(async () => {
    claim = await claimInterviewYear()
  })
  test.afterAll(async () => {
    await claim?.release()
  })

  test("Admissions Staff record a result in the side sheet, then open the full record and come back", async ({ page }) => {
    const year = claim.year
    const lead = await ownLead(year)
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/interviews?year=${year}`)
    await search(page).fill(lead.admissionNumber)
    await listRows(page, year).filter({ hasText: lead.admissionNumber }).click()

    // The interview opens beside the list, which stays where it was.
    await expect(sheet(page).getByRole("heading", { name: lead.studentName })).toBeVisible()
    await expect(sheet(page)).toContainText(`Number ${lead.serialNumber} on the ${year} interview list. Each year's list starts again at 1.`)
    await sheet(page).getByRole("button", { name: "Record result" }).click()
    const form = sheet(page).getByRole("form", { name: "Record result" })
    await form.locator("label").filter({ hasText: "Passed" }).click()
    await form.getByLabel("Score (%)").fill("77")
    await form.getByRole("button", { name: "Save result" }).click()
    await expect(sheet(page).getByRole("status")).toHaveText("Result recorded. The applicant is Interviewed.")
    // The list behind it follows. The sheet is modal, so it closes first.
    await sheet(page).getByRole("button", { name: "Close" }).click()
    await expect(sheet(page)).toHaveCount(0)
    await expect(listRows(page, year).filter({ hasText: lead.admissionNumber })).toContainText("Passed")
    await expect(listRows(page, year).filter({ hasText: lead.admissionNumber })).toContainText("77%")

    await listRows(page, year).filter({ hasText: lead.admissionNumber }).click()
    await sheet(page).getByRole("link", { name: "View full record" }).click()
    await expect(page).toHaveURL(/\/staff\/applicants\/[^?]+\?tab=interview/)
    await expect(page.getByRole("heading", { level: 1, name: lead.studentName })).toBeVisible()
    // The record's round Back returns to the list as it was left, the side sheet open.
    await page.getByRole("main").getByRole("link", { name: "Back", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/staff/interviews\\?year=${year}&q=`))
    await expect(sheet(page).getByRole("heading", { name: lead.studentName })).toBeVisible()
    await sheet(page).getByRole("button", { name: "Close" }).click()
    await expect(search(page)).toHaveValue(lead.admissionNumber)
  })
})

// Axe may report only the accepted white on orange, at the desktop and the
// phone width (docs/agents/workflow.md, Axe scans).
for (const width of [1280, 390]) {
  test(`axe finds nothing on Interviews at ${width}px`, { tag: "@nightly" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await signIn(page, ADMISSIONS)
    await page.goto("/staff/interviews?year=2027")
    await expect(listRows(page, 2027).first()).toBeVisible()
    expect(await axeProblems(page)).toEqual([])
  })
}
