import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import {
  approveReopeningRequest,
  declineLead,
  markLead,
  rejectReopeningRequest,
} from "@/lib/services/lead-closure"
import { createLead, getLead, type LeadStatus } from "@/lib/services/leads"
import { getLeadReopenings, raiseReopeningRequest, withdrawReopeningRequest } from "@/lib/services/reopening-requests"

import { anonClient, asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SECOND_MANAGER, type FixtureStaff } from "../support/fixtures"

// Approving and rejecting a Reopening request (#101), through the lead
// closure module against local Supabase, signed in as each seeded role. Each
// test decides requests on leads of its own.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// An open walk-in lead of the test's own, Visited, or moved to `status` the
// way its own slice would have.
async function openLead(status: Exclude<LeadStatus, "Declined"> = "Visited"): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      // A leading 3 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' numbers.
      contact: { fullName: "Decide Parent", relationship: "Mother", phone: `03${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Decide ${randomUUID().slice(0, 8)}`, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  if (status !== "Visited") {
    await asSystem((sql) =>
      sql.query(
        status === "Applied"
          ? "update public.leads set status = 'Applied', visit_date = null where id = $1"
          : "update public.leads set status = $2 where id = $1",
        status === "Applied" ? [id] : [id, status],
      ),
    )
  }
  return id
}

async function declined(status: Exclude<LeadStatus, "Declined"> = "Visited"): Promise<string> {
  const lead = await openLead(status)
  const result = await declineLead(await signedIn(MANAGER), lead, { reason: "Family changed plans" })
  if (!result.ok) throw new Error(`decline failed: ${result.error}`)
  return lead
}

async function marked(lead: string, mark: "inactive" | "archived"): Promise<string> {
  const result = await markLead(await signedIn(MANAGER), lead, { mark, reason: "Family requested closure", note: "They will call." })
  if (!result.ok) throw new Error(`mark failed: ${result.error}`)
  return lead
}

async function requested(lead: string, by: FixtureStaff = ADMISSIONS): Promise<string> {
  const result = await raiseReopeningRequest(await signedIn(by), lead, { reason: "The family is back.", source: "lead" })
  if (!result.ok) throw new Error(`raise failed: ${JSON.stringify(result.error)}`)
  return result.data
}

type LeadRow = {
  status: LeadStatus
  closure: string | null
  declined_reason: string | null
  declined_at: Date | null
  declined_by: string | null
  status_before_decline: string | null
  closure_reason: string | null
  closure_note: string | null
  closed_at: Date | null
  closed_by: string | null
  initially_declined: boolean
}

async function leadRow(id: string): Promise<LeadRow> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<LeadRow>(
      `select status, closure, declined_reason, declined_at, declined_by, status_before_decline,
              closure_reason, closure_note, closed_at, closed_by, initially_declined
       from public.leads where id = $1`,
      [id],
    )
    return rows[0]
  })
}

async function requestRow(id: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query(
      `select state, requested_by, decided_by, decided_at, rejection_reason, enrol_without_retake, lead_was_declined, restored_status
       from public.reopening_requests where id = $1`,
      [id],
    )
    return rows[0]
  })
}

const CLEARED_DECLINE = { declined_reason: null, declined_at: null, declined_by: null, status_before_decline: null }
const CLEARED_MARK = { closure: null, closure_reason: null, closure_note: null, closed_at: null, closed_by: null }

describe("approving a reopening request", () => {
  test("a lead declined while Enrolled comes back as Interviewed, never Enrolled", async () => {
    const lead = await declined("Enrolled")
    const request = await requested(lead)

    expect(await approveReopeningRequest(await signedIn(MANAGER), request, { enrolWithoutRetake: true })).toEqual({ ok: true, data: null })
    expect(await leadRow(lead)).toMatchObject({ status: "Interviewed", initially_declined: true, ...CLEARED_DECLINE })
    expect(await requestRow(request)).toMatchObject({ lead_was_declined: true, restored_status: "Interviewed", enrol_without_retake: true })
  })

  test("one approval fully reopens a lead both Declined and Archived", async () => {
    const lead = await marked(await declined("Visited"), "archived")
    const request = await requested(lead)

    expect(await approveReopeningRequest(await signedIn(MANAGER), request)).toEqual({ ok: true, data: null })
    expect(await leadRow(lead)).toMatchObject({ status: "Visited", initially_declined: true, ...CLEARED_DECLINE, ...CLEARED_MARK })
    const reopened = await getLead(await signedIn(ADMISSIONS), lead)
    expect(reopened).toMatchObject({ ok: true, data: { status: "Visited", closure: null, initiallyDeclined: true } })
  })
})

describe("rejecting a reopening request", () => {
  test("needs a written reason, keeps the lead closed, and the requester reads the reason", async () => {
    const lead = await declined()
    const request = await requested(lead)
    const manager = await signedIn(MANAGER)

    expect(await rejectReopeningRequest(manager, request, { reason: "   " })).toEqual({ ok: false, error: "invalid" })
    expect(await rejectReopeningRequest(manager, request, { reason: "x".repeat(1001) })).toEqual({ ok: false, error: "invalid" })
    expect(await requestRow(request)).toMatchObject({ state: "pending" })

    expect(await rejectReopeningRequest(manager, request, { reason: "  No places left this year.  " })).toEqual({ ok: true, data: null })
    expect(await requestRow(request)).toMatchObject({
      state: "rejected",
      decided_by: MANAGER.id,
      rejection_reason: "No places left this year.",
      lead_was_declined: null,
      restored_status: null,
    })
    expect(await leadRow(lead)).toMatchObject({ status: "Declined", initially_declined: false })

    const seen = await getLeadReopenings(await signedIn(ADMISSIONS), lead)
    expect(seen).toMatchObject({
      ok: true,
      data: {
        pending: null,
        decided: [{ state: "rejected", decidedBy: MANAGER.name, rejectionReason: "No places left this year." }],
      },
    })
  })
})

describe("a decided request", () => {
  test("refuses any other decision or a withdrawal, and takes the same decision again as done", async () => {
    const approvedLead = await declined("Interviewed")
    const approved = await requested(approvedLead)
    const manager = await signedIn(MANAGER)
    expect(await approveReopeningRequest(manager, approved, { enrolWithoutRetake: false })).toMatchObject({ ok: true })
    const after = await requestRow(approved)

    // A retried click: the same approver, the same answer.
    expect(await approveReopeningRequest(manager, approved, { enrolWithoutRetake: false })).toEqual({ ok: true, data: null })
    expect(await requestRow(approved)).toEqual(after)

    expect(await approveReopeningRequest(manager, approved, { enrolWithoutRetake: true })).toEqual({ ok: false, error: "not-pending" })
    expect(await approveReopeningRequest(await signedIn(SECOND_MANAGER), approved, { enrolWithoutRetake: false })).toEqual({
      ok: false,
      error: "not-pending",
    })
    expect(await rejectReopeningRequest(manager, approved, { reason: "Changed my mind." })).toEqual({ ok: false, error: "not-pending" })
    expect(await withdrawReopeningRequest(await signedIn(ADMISSIONS), approved)).toEqual({ ok: false, error: "not-pending" })
    expect(await requestRow(approved)).toEqual(after)

    const rejected = await requested(await declined())
    expect(await rejectReopeningRequest(manager, rejected, { reason: "Not this year." })).toMatchObject({ ok: true })
    expect(await rejectReopeningRequest(manager, rejected, { reason: "Not this year." })).toEqual({ ok: true, data: null })
    expect(await rejectReopeningRequest(manager, rejected, { reason: "Another reason." })).toEqual({ ok: false, error: "not-pending" })
    expect(await approveReopeningRequest(manager, rejected)).toEqual({ ok: false, error: "not-pending" })

    const withdrawn = await requested(await declined())
    expect(await withdrawReopeningRequest(await signedIn(ADMISSIONS), withdrawn)).toMatchObject({ ok: true })
    expect(await approveReopeningRequest(manager, withdrawn)).toEqual({ ok: false, error: "not-pending" })
    expect(await rejectReopeningRequest(manager, withdrawn, { reason: "Too late." })).toEqual({ ok: false, error: "not-pending" })

    // Nor can the database owner change a decided request.
    await expect(
      asSystem((sql) => sql.query("update public.reopening_requests set rejection_reason = 'x' where id = $1", [rejected])),
    ).rejects.toThrow("update_refused")
  })
})

describe("who may decide", () => {
  test("only staff with reopenings.approve; Admissions Staff, the Accountant and visitors are refused", async () => {
    const lead = await declined()
    const request = await requested(lead)

    for (const person of [ADMISSIONS, ACCOUNTANT]) {
      const staff = await signedIn(person)
      expect(await approveReopeningRequest(staff, request), person.name).toEqual({ ok: false, error: "forbidden" })
      expect(await rejectReopeningRequest(staff, request, { reason: "No." }), person.name).toEqual({ ok: false, error: "forbidden" })
    }
    expect(await approveReopeningRequest(anonClient(), request)).toEqual({ ok: false, error: "forbidden" })
    expect(await rejectReopeningRequest(anonClient(), request, { reason: "No." })).toEqual({ ok: false, error: "forbidden" })
    expect(await requestRow(request)).toMatchObject({ state: "pending" })

    // The permission alone is enough, without any other.
    const approver = await createThrowawayStaff(["leads.view", "reopenings.approve"])
    expect(await approveReopeningRequest(await signedIn(approver), request)).toEqual({ ok: true, data: null })
    expect(await requestRow(request)).toMatchObject({ state: "approved", decided_by: approver.id })
  })
})
