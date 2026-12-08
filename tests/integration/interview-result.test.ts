import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadHistory } from "@/lib/services/audit"
import {
  getLeadInterviews,
  recordInterviewResult,
  registerForInterview,
  type InterviewResultInput,
} from "@/lib/services/interviews"
import { createLead, type LeadStatus } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, SUPER_ADMIN } from "../support/fixtures"

// Recording and correcting an interview result through the interview module,
// against local Supabase. Each test registers leads of its own; the seeded
// ones are only read.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

const PASS: InterviewResultInput = { interviewDate: today, result: "Passed", score: 78.5 }

async function rows<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

// A lead of the test's own, registered for interview: Visited by default (a
// walk-in) or Applied (the Admission form).
async function registeredLead(start: "walk-in" | "admission-form" = "walk-in") {
  const creator = start === "walk-in" ? await signedIn(ADMISSIONS) : secretClient()
  const created = await createLead(creator, {
    guardian: {
      // A leading 6 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' 07 numbers.
      contact: { fullName: "Result Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Candidate ${randomUUID().slice(0, 8)}`, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: start === "walk-in" ? { kind: "walk-in", visitDate: yesterday } : { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return { leadId: created.data.leadId, interviewId: registered.data.interviewId, serialNumber: registered.data.serialNumber }
}

type Stored = {
  status: LeadStatus
  visit_date: string | null
  serial_number: number
  interview_date: string | null
  result: string | null
  score: string | null
  fee_status: string
  locked_amount: number | null
}

async function stored(interviewId: string): Promise<Stored> {
  const [row] = await rows<Stored>(
    `select l.status, l.visit_date::text, i.serial_number, i.interview_date::text, i.result::text, i.score::text,
            i.fee_status::text, i.locked_amount
     from public.interviews i join public.leads l on l.id = i.lead
     where i.id = $1`,
    [interviewId],
  )
  return row
}

async function interviewHistory(leadId: string) {
  const history = await getLeadHistory(await signedIn(SUPER_ADMIN), leadId)
  if (!history.ok) throw new Error("history failed")
  return history.data.entries
}

describe("recording an interview result", () => {
  test("on an Applied lead, records the visit on the interview date and moves the lead to Interviewed in one step", async () => {
    const { leadId, interviewId } = await registeredLead("admission-form")

    expect((await recordInterviewResult(await signedIn(ADMISSIONS), interviewId, PASS)).ok).toBe(true)

    expect(await stored(interviewId)).toMatchObject({ status: "Interviewed", visit_date: today })
    const statusChanges = (await interviewHistory(leadId))
      .filter((entry) => entry.record === "lead" && entry.action === "update")
      .map((entry) => entry.changes.find((change) => change.field === "status"))
      .reverse()
    expect(statusChanges).toEqual([
      { field: "status", from: "Applied", to: "Visited" },
      { field: "status", from: "Visited", to: "Interviewed" },
    ])
  })

  test("on an Applied lead, a role without visits.record is refused and nothing changes", async () => {
    const { interviewId } = await registeredLead("admission-form")
    const recorder = await createThrowawayStaff(["leads.view", "interviews.record"])

    expect(await recordInterviewResult(await signedIn(recorder), interviewId, PASS)).toEqual({ ok: false, error: "forbidden" })
    expect(await stored(interviewId)).toMatchObject({ status: "Applied", visit_date: null, result: null })
  })
})

describe("correcting an interview result", () => {
  test("changes only the interview: status, S/N, fee status and locked amount stay as they were", async () => {
    const { leadId, interviewId, serialNumber } = await registeredLead()
    const staff = await signedIn(ADMISSIONS)
    await recordInterviewResult(staff, interviewId, PASS)
    await asSystem((sql) =>
      sql.query("update public.interviews set fee_status = 'Paid', locked_amount = 40000, locked_discount_applied = true where id = $1", [interviewId]),
    )

    const corrected = await recordInterviewResult(staff, interviewId, { interviewDate: today, result: "Failed", score: 48 })

    expect(corrected).toEqual({ ok: true, data: { firstRecording: false, changed: true } })
    expect(await stored(interviewId)).toEqual({
      status: "Interviewed",
      visit_date: yesterday,
      serial_number: serialNumber,
      interview_date: today,
      result: "Failed",
      score: "48",
      fee_status: "Paid",
      locked_amount: 40000,
    })
    expect(await getLeadInterviews(staff, leadId)).toMatchObject({
      ok: true,
      data: [{ result: "Failed", nextAction: "Contact the admissions office" }],
    })
  })
})

describe("who may record a result", () => {
  test("a closed lead is refused", async () => {
    const { leadId, interviewId } = await registeredLead()
    await asSystem((sql) => sql.query("update public.leads set closure = 'Inactive', closure_reason = 'Duplicate record' where id = $1", [leadId]))

    expect(await recordInterviewResult(await signedIn(ADMISSIONS), interviewId, PASS)).toEqual({ ok: false, error: "lead_closed" })
    expect(await stored(interviewId)).toMatchObject({ result: null })
  })

  test("the Accountant is refused", async () => {
    const { interviewId } = await registeredLead()
    expect(await recordInterviewResult(await signedIn(ACCOUNTANT), interviewId, PASS)).toEqual({ ok: false, error: "forbidden" })
    expect(await stored(interviewId)).toMatchObject({ result: null })
  })
})
