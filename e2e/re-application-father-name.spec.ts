import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { createLead, type LeadClass } from "@/lib/services/leads"
import { linkSibling } from "@/lib/services/sibling-groups"

import { asSystem, secretClient, signedIn } from "../tests/support/db"
import { claimFeeYear, type FeeYearClaim } from "../tests/support/fee-years"
import { ACCOUNTANT, ADMISSIONS } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Apply on a Re-application's Father's full name row (#421; prototype
// R7iqdhBfR5fPRu12jTbxMz): a child in no sibling group takes the name at once,
// and a name that would take a child out of its sibling group asks first.
// Each test records its own leads and re-application. Every name and number
// is made up for the test.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
// A leading 067 keeps it clear of the seeded numbers and the other suites.
const localPhone = () => `067${String(randomInt(0, 10_000_000)).padStart(7, "0")}`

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

let claims: FeeYearClaim[] = []
test.afterEach(async () => {
  await Promise.all(claims.map((claim) => claim.release()))
  claims = []
})

async function yearWithSchedule() {
  const claim = await claimFeeYear()
  claims.push(claim)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error("schedule failed")
  return claim.year
}

// A Passed child whose father's full name comes from the student's name.
async function child(fatherName: string, className: LeadClass, year?: number) {
  const phone = localPhone()
  const studentName = `AMINA${letters(3)} ${fatherName}`
  const admissions = await signedIn(ADMISSIONS)
  const created = await createLead(admissions, {
    guardian: { contact: { fullName: `MWANAISHA ${letters(5)} JUMA`, relationship: "Mother", phone } },
    student: { fullName: studentName, className, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const leadId = created.data.leadId
  if (year !== undefined) {
    const registered = await registerForInterview(admissions, leadId)
    if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
    const recorded = await recordInterviewResult(admissions, registered.data.interviewId, { interviewDate: today, result: "Passed", score: 80 })
    if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
    await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [leadId, year]))
  }
  return { leadId, studentName, phone, className }
}

// The same child sent again from the same phone, with another father's name.
async function reApplied(lead: { leadId: string; studentName: string; phone: string; className: LeadClass }, father: string) {
  const contact = await asSystem(
    async (sql) =>
      (
        await sql.query<{ full_name: string; year: number }>(
          `select g.full_name, l.enrollment_year as year from public.leads l
           join public.guardian_contacts g on g.id = l.guardian_contact_id where l.id = $1`,
          [lead.leadId],
        )
      ).rows[0],
  )
  const recorded = await secretClient().rpc("record_re_application", {
    lead_id: lead.leadId,
    submission_key: randomUUID(),
    submitted: {
      contact: { full_name: contact.full_name, relationship: "Mother", phone: lead.phone },
      student: {
        full_name: lead.studentName,
        father_full_name: father,
        class_name: lead.className,
        enrollment_year: contact.year,
        day_or_boarding: "Day",
      },
    },
  })
  if (recorded.error) throw new Error(`could not record a re-application: ${recorded.error.message}`)
  return recorded.data as string
}

async function signIn(page: Page) {
  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const fatherRow = (page: Page) =>
  page.getByRole("table", { name: "Compared with the application" }).getByRole("row", { name: /^Father’s full name/ })

test.describe("the father's full name on a re-application", () => {
  test("a child in no sibling group takes the name sent at once", async ({ page }) => {
    const stored = `ALI${letters(4)} HASSAN${letters(4)}`
    const lead = await child(stored, "STD 3")
    const sent = `ALI${letters(4)} OMAR${letters(4)} MOHAMED${letters(4)}`
    const id = await reApplied(lead, sent)
    await signIn(page)
    await page.goto(`/staff/re-applications/${id}`)

    await expect(page.getByRole("main")).toContainText("1 field differs from the application.")
    await expect(fatherRow(page)).toContainText("Differs")
    await expect(fatherRow(page)).toContainText(stored)
    await expect(fatherRow(page)).toContainText(sent)
    await fatherRow(page).getByRole("button", { name: "Apply Father’s full name" }).click()

    await expect(page.getByText("Father’s full name applied to the application.")).toBeVisible()
    await expect(fatherRow(page)).toContainText("Matches now")
    await expect(fatherRow(page).getByRole("button", { name: "Apply Father’s full name" })).toHaveCount(0)
  })

  test("a name that would take the child off the Sibling 10% asks first, and saves only on Apply this name", async ({ page }) => {
    const year = await yearWithSchedule()
    const shared = `ALI${letters(4)} HASSAN${letters(4)}`
    const dear = await child(shared, "STD 2", year)
    const cheap = await child(shared, "KG 1", year)
    const linked = await linkSibling(await signedIn(ADMISSIONS), { leadId: cheap.leadId, siblingOfLeadId: dear.leadId })
    if (!linked.ok || linked.data.kind !== "linked") throw new Error(`link failed: ${JSON.stringify(linked)}`)
    const sent = `OMARI${letters(4)} JUMA${letters(4)} SALIM${letters(4)}`
    const id = await reApplied(cheap, sent)
    await signIn(page)
    await page.goto(`/staff/re-applications/${id}`)

    await fatherRow(page).getByRole("button", { name: "Apply Father’s full name" }).click()
    let sheet = page.getByRole("dialog", { name: "The fathers’ names don’t match" })
    await expect(sheet).toContainText(sent)
    await expect(sheet).toContainText(shared)
    await expect(sheet).toContainText("off the Sibling 10%")
    await expect(sheet).toContainText("TZS 990,000 becomes TZS 1,100,000.")

    // Keep the name on file: nothing saved, Apply still offered.
    await sheet.getByRole("button", { name: "Keep the name on file" }).click()
    await expect(page.getByText("Nothing saved. The father’s name is as it was.")).toBeVisible()
    await expect(fatherRow(page).getByRole("button", { name: "Apply Father’s full name" })).toBeVisible()

    await fatherRow(page).getByRole("button", { name: "Apply Father’s full name" }).click()
    sheet = page.getByRole("dialog", { name: "The fathers’ names don’t match" })
    await sheet.getByRole("button", { name: "Apply this name" }).click()

    // Saved: the Sibling request comes next, and once it is put aside the row matches.
    const request = page.getByRole("dialog", { name: "Request the Sibling discount" })
    await expect(request).toBeVisible()
    await request.getByRole("button", { name: "Cancel" }).click()
    await expect(fatherRow(page)).toContainText("Matches now")
  })
})
