import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import { releaseResult } from "@/lib/services/result-release"

import { asSystem, createThrowawayStaff, signedIn } from "../tests/support/db"
import { claimFeeYear, type FeeYearClaim } from "../tests/support/fee-years"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// The Conditional interview result (prototype v7, 2026-11-27): recording it,
// the head of school marking its agreement signed, and the Accountant's
// warning while it isn't.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function signIn(page: Page, person: Pick<FixtureStaff, "email" | "password">) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

let claims: FeeYearClaim[] = []

test.afterEach(async () => {
  await Promise.all(claims.map((claim) => claim.release()))
  claims = []
})

const AMOUNTS: FeeAmounts = {
  bands: {
    nursery: { day: 1_100_000, boarding: 3_000_000 },
    primary_lower: { day: 2_000_000, boarding: 3_000_000 },
    primary_upper: { day: 2_100_000, boarding: 3_300_000 },
    secondary: { day: 2_800_000, boarding: 4_300_000 },
  },
  split: { first: 40, second: 40, third: 20 },
  dueDates: { first: "2026-11-01", second: "2027-04-01", third: "2027-06-01" },
  minimumDeposit: 300_000,
  preFormOne: { day: 450_000, boarding: 580_000 },
}

// A walk-in lead of the test's own, registered for interview with its fee
// Paid, in a fee year it claims with a schedule of its own.
async function registeredLead(): Promise<{ id: string; interviewId: string }> {
  const claim = await claimFeeYear()
  claims.push(claim)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error("setup failed")
  const admissions = await signedIn(ADMISSIONS)
  const phone = `04${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
  const created = await createLead(admissions, {
    guardian: { contact: { fullName: `Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone } },
    student: { fullName: `Candidate ${randomUUID().slice(0, 6)}`, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(admissions, created.data.leadId)
  if (!registered.ok) throw new Error(registered.error)
  const paid = await setInterviewFeeStatus(await signedIn(ACCOUNTANT), registered.data.interviewId, "paid")
  if (!paid.ok) throw new Error(paid.error)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [created.data.leadId, claim.year]))
  return { id: created.data.leadId, interviewId: registered.data.interviewId }
}

// Conditional, and the result sent, so the agreement is the next step.
async function conditionalLead() {
  const lead = await registeredLead()
  const admissions = await signedIn(ADMISSIONS)
  const recorded = await recordInterviewResult(admissions, lead.interviewId, { interviewDate: today, result: "Conditional", score: 47 })
  if (!recorded.ok) throw new Error(recorded.error)
  const sent = await releaseResult(admissions, lead.interviewId, "sms", { officePhone: "+255 673 526 644" })
  if (!sent.ok) throw new Error(sent.error)
  return lead
}

const panel = (page: Page) => page.getByRole("region", { name: "Interview" })
const nextStep = (page: Page) => page.getByRole("region", { name: "Next step" })

test.describe("a Conditional interview result", () => {

  test("other staff wait for the agreement; the head of school marks it signed", async ({ page, browser }) => {
    const lead = await conditionalLead()
    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead.id))
    await expect(nextStep(page)).toContainText("Next step: Waiting for the agreement")
    await expect(nextStep(page)).toContainText("The family signs at the Head of Primary School's office.")
    await expect(nextStep(page).getByRole("button", { name: "Mark agreement signed" })).toHaveCount(0)

    const head = await createThrowawayStaff(["leads.view", "agreements.mark"])
    const headPage = await (await browser.newContext()).newPage()
    await signIn(headPage, head)
    await headPage.goto(leadUrl(lead.id))
    await expect(nextStep(headPage)).toContainText("Next step: Get the agreement signed")
    await nextStep(headPage).getByRole("button", { name: "Mark agreement signed" }).click()
    await expect(nextStep(headPage).getByRole("status")).toHaveText("Agreement marked signed.")
    await expect(nextStep(headPage)).toContainText("Next step: Collect the School fee")

    await headPage.goto(leadUrl(lead.id, "Interview"))
    await expect(panel(headPage)).toContainText(`Signed on ${formatDate(today)}`)
    await expect(panel(headPage)).toContainText(`marked by ${head.name}`)
  })
})
