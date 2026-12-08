import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { changeFollowUpDate, scheduleFollowUp } from "@/lib/services/follow-ups"
import { createLead } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER } from "../support/fixtures"

// Scheduling a follow-up and changing its date through the follow-up module,
// against local Supabase. Each test makes its own leads; the seeded ones are
// only read or refused.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// Slice 2's seeded closed leads.
const ARCHIVED = "1ead0000-0000-4000-8000-000000000005"
const DECLINED = "1ead0000-0000-4000-8000-000000000006"
// Slice 7's seeded open follow-up on Salma's lead.
const SALMA_OPEN = "f0110000-0000-4000-8000-000000000014"

// A YYYY-MM-DD date `days` after `date`.
function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

async function newLead(): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Follow-up Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

async function followUpsOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{ id: string; due_on: string; replaces_id: string | null }>(
          "select id, to_char(due_on, 'YYYY-MM-DD') as due_on, replaces_id from public.follow_ups where lead_id = $1 order by created_at",
          [leadId],
        )
      ).rows,
  )
}

describe("scheduling a follow-up", () => {
  test("two staff scheduling the same lead at once schedule it once", async () => {
    const lead = await newLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

    const results = await Promise.all([
      scheduleFollowUp(one, lead, { dueOn: addDays(today, 1) }),
      scheduleFollowUp(other, lead, { dueOn: addDays(today, 2) }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: { kind: "conflict" } }])
    expect(await followUpsOf(lead)).toHaveLength(1)
  })

  test("refuses the seeded Declined and Archived leads as read-only", async () => {
    const staff = await signedIn(ADMISSIONS)
    for (const lead of [DECLINED, ARCHIVED]) {
      expect(await scheduleFollowUp(staff, lead, { dueOn: addDays(today, 1) }), lead).toEqual({
        ok: false,
        error: { kind: "read-only" },
      })
    }
    expect(await followUpsOf(DECLINED)).toEqual([])
  })
})

describe("changing a follow-up's date", () => {
  test("a follow-up already replaced is a conflict, so two changes at once make one", async () => {
    const lead = await newLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])
    const first = await scheduleFollowUp(one, lead, { dueOn: addDays(today, 1) })
    if (!first.ok) throw new Error("schedule failed")

    const results = await Promise.all([
      changeFollowUpDate(one, first.data.followUpId, { dueOn: addDays(today, 3), reason: "First change." }),
      changeFollowUpDate(other, first.data.followUpId, { dueOn: addDays(today, 4), reason: "Second change." }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: { kind: "conflict" } }])
    expect(await followUpsOf(lead)).toHaveLength(2)
  })

  test("refuses a follow-up whose lead closed after it was scheduled", async () => {
    const lead = await newLead()
    const staff = await signedIn(ADMISSIONS)
    const first = await scheduleFollowUp(staff, lead, { dueOn: addDays(today, 1) })
    if (!first.ok) throw new Error("schedule failed")
    await asSystem((sql) => sql.query("update public.leads set closure = 'Inactive', closure_reason = 'Duplicate record' where id = $1", [lead]))

    expect(await changeFollowUpDate(staff, first.data.followUpId, { dueOn: addDays(today, 2), reason: "Moved on." })).toEqual({
      ok: false,
      error: { kind: "read-only" },
    })
    expect(await followUpsOf(lead)).toHaveLength(1)
  })
})

describe("who may schedule or change a follow-up", () => {
  test("the Accountant, deactivated staff and a role without follow_ups.record are refused", async () => {
    const lead = await newLead()
    const viewer = await createThrowawayStaff(["leads.view", "leads.edit"])
    for (const person of [ACCOUNTANT, DEACTIVATED, viewer]) {
      const client = await signedIn(person)
      expect(await scheduleFollowUp(client, lead, { dueOn: today }), person.email).toEqual({ ok: false, error: { kind: "forbidden" } })
      expect(await changeFollowUpDate(client, SALMA_OPEN, { dueOn: today, reason: "Moved." }), person.email).toEqual({
        ok: false,
        error: { kind: "forbidden" },
      })
    }
    expect(await followUpsOf(lead)).toEqual([])
  })
})
