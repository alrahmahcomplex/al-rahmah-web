import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import {
  getLeadFollowUps,
  recordFollowUp,
  scheduleFollowUp,
  type ContactRecord,
} from "@/lib/services/follow-ups"
import { createLead } from "@/lib/services/leads"

import { createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Recording a contact on a lead (#91) through the follow-up module, against
// local Supabase. Each test makes its own leads; the seeded ones are only
// read or refused.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// Slice 2's seeded Declined lead.
const DECLINED = "1ead0000-0000-4000-8000-000000000006"

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

async function newLead(): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Contact Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

async function scheduled(leadId: string, days = 1): Promise<string> {
  const result = await scheduleFollowUp(await signedIn(ADMISSIONS), leadId, { dueOn: addDays(today, days) })
  if (!result.ok) throw new Error(`schedule failed: ${JSON.stringify(result.error)}`)
  return result.data.followUpId
}

function contact(followUpId: string | null, overrides: Partial<ContactRecord> = {}): ContactRecord {
  return {
    followUpId,
    comment: "Spoke with the father about the interview date.",
    method: "Phone call",
    contactedBy: ADMISSIONS.id,
    contactedAt: new Date(Date.now() - 60_000).toISOString(),
    outcome: { kind: "next_date", dueOn: addDays(today, 7), note: "Confirm the interview." },
    ...overrides,
  }
}

async function recordsOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) => (await sql.query("select id from public.follow_up_records where lead_id = $1", [leadId])).rows,
  )
}

describe("recording a contact", () => {
  test("nobody else may name the Super Admin as the one who made the contact", async () => {
    const lead = await newLead()
    for (const person of [ADMISSIONS, MANAGER]) {
      expect(await recordFollowUp(await signedIn(person), lead, contact(null, { contactedBy: SUPER_ADMIN.id })), person.email).toEqual({
        ok: false,
        error: { kind: "invalid", field: "contacted_by" },
      })
    }
    expect(await recordsOf(lead)).toEqual([])
  })

  test("two staff recording the same follow-up at once end with one record and one conflict", async () => {
    const lead = await newLead()
    const planned = await scheduled(lead)
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

    const results = await Promise.all([
      recordFollowUp(one, lead, contact(planned, { comment: "First call." })),
      recordFollowUp(other, lead, contact(planned, { comment: "Second call.", contactedBy: MANAGER.id })),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: { kind: "conflict" } }])
    expect(await recordsOf(lead)).toHaveLength(1)
    const read = await getLeadFollowUps(one, lead)
    expect(read.ok && read.data.earlier.length).toBe(1)
  })

  test("two unplanned contacts at once also end with one", async () => {
    const lead = await newLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])
    const results = await Promise.all([recordFollowUp(one, lead, contact(null)), recordFollowUp(other, lead, contact(null))])
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: { kind: "conflict" } }])
    expect(await recordsOf(lead)).toHaveLength(1)
  })

  test("refuses a closed lead as read-only, and a lead that does not exist as not found", async () => {
    const staff = await signedIn(ADMISSIONS)
    expect(await recordFollowUp(staff, DECLINED, contact(null))).toEqual({ ok: false, error: { kind: "read-only" } })
    expect(await recordFollowUp(staff, randomUUID(), contact(null))).toEqual({ ok: false, error: { kind: "not-found" } })
    expect(await recordFollowUp(staff, "not-a-uuid", contact(null))).toEqual({ ok: false, error: { kind: "not-found" } })
    expect(await recordsOf(DECLINED)).toEqual([])
  })
})

describe("who may record a contact", () => {
  test("the Accountant, deactivated staff and a role without follow_ups.record are refused", async () => {
    const lead = await newLead()
    const viewer = await createThrowawayStaff(["leads.view", "leads.edit"])
    for (const person of [ACCOUNTANT, DEACTIVATED, viewer]) {
      expect(await recordFollowUp(await signedIn(person), lead, contact(null)), person.email).toEqual({
        ok: false,
        error: { kind: "forbidden" },
      })
    }
    expect(await recordsOf(lead)).toEqual([])
  })
})
