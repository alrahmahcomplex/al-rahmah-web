import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadHistory } from "@/lib/services/audit"
import { recordInterviewResult, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import { getLatestResultRelease, getResultRelease, getResultReleases, releaseResult } from "@/lib/services/result-release"

import { asSystem, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Releasing an interview result through the result-release module, against
// local Supabase. The seeded slice 6 leads are only read, and refusals record
// nothing; every release happens on a lead of the test's own.

const OFFICE = { officePhone: "+255 673 526 644" }
const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// supabase/seeds/60_results.sql and 50_interviews.sql.
const SEEDED = {
  // Passed, Paid, with a separate WhatsApp number.
  whatsapp: { lead: "1ead0000-0000-4000-8000-000000000601", interview: "1e7e0000-0000-4000-8000-000000000601" },
  // Passed, Not Paid.
  notPaid: { lead: "1ead0000-0000-4000-8000-000000000603", interview: "1e7e0000-0000-4000-8000-000000000603" },
  // Retaken: the earlier interview and the current one.
  retaken: {
    lead: "1ead0000-0000-4000-8000-000000000604",
    earlier: "1e7e0000-0000-4000-8000-000000000604",
    current: "1e7e0000-0000-4000-8000-000000000605",
  },
  // Slice 5: registered, no result yet.
  noResult: { lead: "1ead0000-0000-4000-8000-000000000501", interview: "1e7e0000-0000-4000-8000-000000000501" },
}

// A number of the test's own. A leading 6 keeps it clear of the seeded
// 700 000 numbers.
function mobile() {
  return `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

// A landline-shaped number of the test's own: Dar es Salaam's 022.
function landline() {
  return `022${String(randomInt(0, 10_000_000)).padStart(7, "0")}`
}

// A lead of the test's own, interviewed with the result, and its fee Paid
// unless asked otherwise.
async function interviewedLead({
  phone = mobile(),
  whatsapp,
  result = "Passed",
  score = 78,
  paid = true,
  parentName = "Release Parent",
}: {
  phone?: string
  whatsapp?: string
  result?: "Passed" | "Failed"
  score?: number
  paid?: boolean
  parentName?: string
} = {}) {
  const studentName = `Candidate ${randomUUID().slice(0, 8)}`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: parentName, relationship: "Mother", phone, whatsapp } },
    student: { fullName: studentName, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const leadId = created.data.leadId
  const registered = await registerForInterview(await signedIn(ADMISSIONS), leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const interviewId = registered.data.interviewId
  const recorded = await recordInterviewResult(await signedIn(ADMISSIONS), interviewId, { interviewDate: today, result, score })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  if (paid) {
    const marked = await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")
    if (!marked.ok) throw new Error(`fee failed: ${marked.error}`)
  }
  return { leadId, interviewId, studentName, admissionNumber: created.data.admissionNumber }
}

async function close(leadId: string, state: "Declined" | "Inactive" | "Archived") {
  const change =
    state === "Declined"
      ? "status = 'Declined', declined_reason = 'School decision'"
      : `closure = '${state}', closure_reason = 'Duplicate record'`
  await asSystem((sql) => sql.query(`update public.leads set ${change} where id = $1`, [leadId]))
}

async function releaseCount(interviewId: string) {
  const releases = await getResultReleases(await signedIn(SUPER_ADMIN), interviewId)
  if (!releases.ok) throw new Error(releases.error)
  return releases.data.length
}

describe("the gate", () => {
  test("a result whose fee is Not Paid is refused as not_paid, with the amount owed", async () => {
    const staff = await signedIn(ADMISSIONS)
    expect(await getResultRelease(staff, SEEDED.notPaid.lead, OFFICE)).toMatchObject({
      ok: true,
      data: { interviewId: SEEDED.notPaid.interview, blocked: "not_paid", amountOwed: 50000, offer: null },
    })
    expect(await releaseResult(staff, SEEDED.notPaid.interview, "whatsapp", OFFICE)).toEqual({ ok: false, error: "not_paid" })
    expect(await releaseCount(SEEDED.notPaid.interview)).toBe(0)
  })
})

describe("who may send", () => {
  test("the Accountant sees whether and when it was sent, with nothing to send, and is refused as forbidden", async () => {
    const { leadId, interviewId } = await interviewedLead()
    expect((await releaseResult(await signedIn(ADMISSIONS), interviewId, "whatsapp", OFFICE)).ok).toBe(true)

    const accountant = await signedIn(ACCOUNTANT)
    const view = await getResultRelease(accountant, leadId, OFFICE)
    expect(view).toMatchObject({
      ok: true,
      data: { interviewId, blocked: null, canSend: false, offer: null, latestRelease: { channel: "whatsapp", releasedBy: ADMISSIONS.name }, releaseCount: 1 },
    })
    // Nothing of the message or the numbers reaches a caller who can't send.
    expect(JSON.stringify(view)).not.toMatch(/Assalaam|\+255/)

    expect(await releaseResult(accountant, interviewId, "whatsapp", OFFICE)).toEqual({ ok: false, error: "forbidden" })
    expect(await releaseCount(interviewId)).toBe(1)
  })

  test("a deactivated staff member is refused everything", async () => {
    const deactivated = await signedIn(DEACTIVATED)
    expect(await getResultRelease(deactivated, SEEDED.whatsapp.lead, OFFICE)).toEqual({ ok: false, error: "forbidden" })
    expect(await releaseResult(deactivated, SEEDED.whatsapp.interview, "whatsapp", OFFICE)).toEqual({ ok: false, error: "forbidden" })
    expect(await getResultReleases(deactivated, SEEDED.whatsapp.interview)).toEqual({ ok: false, error: "forbidden" })
    expect(await getLatestResultRelease(deactivated, SEEDED.whatsapp.interview)).toEqual({ ok: false, error: "forbidden" })
    expect(await releaseCount(SEEDED.whatsapp.interview)).toBe(0)
  })
})

describe("the message and the channel", () => {
  test("WhatsApp is refused as no_whatsapp_number when no number is a Tanzanian mobile", async () => {
    const { leadId, interviewId } = await interviewedLead({ phone: "+447700900123" })
    const staff = await signedIn(ADMISSIONS)
    expect(await getResultRelease(staff, leadId, OFFICE)).toMatchObject({
      ok: true,
      data: { blocked: null, offer: { channel: "sms", whatsappPhone: null, whatsappMessage: null, directPhone: "+447700900123" } },
    })
    expect(await releaseResult(staff, interviewId, "whatsapp", OFFICE)).toEqual({ ok: false, error: "no_whatsapp_number" })
    expect(await releaseCount(interviewId)).toBe(0)
  })
})

describe("the record", () => {
  test("the lead's history shows who sent it, by which channel, the result, score and template, and no phone number", async () => {
    const phone = mobile()
    const whatsapp = `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
    const { leadId, interviewId } = await interviewedLead({ phone, whatsapp, result: "Passed", score: 66.5 })
    expect((await releaseResult(await signedIn(ADMISSIONS), interviewId, "whatsapp", OFFICE)).ok).toBe(true)

    const history = await getLeadHistory(await signedIn(SUPER_ADMIN), leadId)
    if (!history.ok) throw new Error(history.error)
    const entry = history.data.entries.find((e) => e.action === "result_released")
    expect(entry).toMatchObject({ actor: ADMISSIONS.name, record: null })
    expect(Object.fromEntries(entry!.changes.map((c) => [c.field, c.to]))).toEqual({
      interview_id: interviewId,
      serial_number: expect.any(Number),
      channel: "whatsapp",
      number_used: "whatsapp",
      result: "Passed",
      score: 66.5,
      template_id: "whatsapp_passed_v1",
    })
    const recorded = JSON.stringify(entry)
    expect(recorded).not.toContain(phone.slice(1))
    expect(recorded).not.toContain(whatsapp.slice(1))
  })
})

describe("sending by SMS", () => {
  test("an SMS release passes the same gate: closed, Not Paid and earlier interviews are refused and nothing is recorded", async () => {
    const staff = await signedIn(ADMISSIONS)
    expect(await releaseResult(staff, SEEDED.notPaid.interview, "sms", OFFICE)).toEqual({ ok: false, error: "not_paid" })
    expect(await releaseResult(staff, SEEDED.noResult.interview, "sms", OFFICE)).toEqual({ ok: false, error: "no_result" })
    expect(await releaseResult(staff, SEEDED.retaken.earlier, "sms", OFFICE)).toEqual({ ok: false, error: "not_current" })

    const { leadId, interviewId } = await interviewedLead({ phone: landline() })
    await close(leadId, "Archived")
    expect(await releaseResult(staff, interviewId, "sms", OFFICE)).toEqual({ ok: false, error: "lead_closed" })
    expect(await releaseCount(interviewId)).toBe(0)
  })
})

describe("a send from a stale page", () => {
  test("a page that saw no release is refused once someone else has sent the result, and records nothing", async () => {
    const { interviewId } = await interviewedLead()
    // Another member of staff sends it after the page loaded.
    expect((await releaseResult(await signedIn(MANAGER), interviewId, "sms", OFFICE)).ok).toBe(true)

    for (const channel of ["whatsapp", "sms"] as const) {
      expect(await releaseResult(await signedIn(ADMISSIONS), interviewId, channel, { ...OFFICE, seenReleases: 0 })).toEqual({
        ok: false,
        error: "sent_meanwhile",
      })
    }
    expect(await releaseCount(interviewId)).toBe(1)
  })
})
