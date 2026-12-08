import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { declineLead, type DeclinedReason } from "@/lib/services/lead-closure"
import { createLead, updateLeadDetails, type LeadStatus } from "@/lib/services/leads"

import { anonClient, asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Declining a lead through the lead closure module (#97), against local
// Supabase. Each test declines leads of its own; the seeded ones are only
// read or refused.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// Slice 2's seeded closed leads.
const ARCHIVED = "1ead0000-0000-4000-8000-000000000005"
const DECLINED = "1ead0000-0000-4000-8000-000000000006"

type DeclineRow = {
  status: LeadStatus
  declined_reason: DeclinedReason | null
  declined_explanation: string | null
  declined_at: Date | null
  declined_by: string | null
  status_before_decline: LeadStatus | null
}

async function read(leadId: string): Promise<DeclineRow> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<DeclineRow>(
      `select status, declined_reason, declined_explanation, declined_at, declined_by, status_before_decline
       from public.leads where id = $1`,
      [leadId],
    )
    return rows[0]
  })
}

// A lead of the test's own: a walk-in (Visited) by default, or Applied from
// the Admission form.
async function newLead(start: "walk-in" | "admission-form" = "walk-in"): Promise<string> {
  const creator = start === "walk-in" ? await signedIn(ADMISSIONS) : secretClient()
  const created = await createLead(creator, {
    guardian: {
      // A leading 5 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' numbers.
      contact: { fullName: "Decline Parent", relationship: "Mother", phone: `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Decline ${randomUUID().slice(0, 8)}`, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: start === "walk-in" ? { kind: "walk-in", visitDate: today } : { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

describe("declining a lead", () => {
  test("refuses a lead that is already Declined or carries a closure mark", async () => {
    const manager = await signedIn(MANAGER)
    const lead = await newLead()
    await declineLead(manager, lead, { reason: "School decision" })
    const declinedOnce = await read(lead)

    expect(await declineLead(manager, lead, { reason: "Fees or cost" })).toEqual({ ok: false, error: "lead-closed" })
    expect(await read(lead)).toEqual(declinedOnce)
    expect(await declineLead(manager, DECLINED, { reason: "Fees or cost" })).toEqual({ ok: false, error: "lead-closed" })
    const archived = await read(ARCHIVED)
    expect(await declineLead(manager, ARCHIVED, { reason: "Fees or cost" })).toEqual({ ok: false, error: "lead-closed" })
    expect(await read(ARCHIVED)).toEqual(archived)
  })

  test("two staff declining the same lead at once decline it once", async () => {
    const lead = await newLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

    const results = await Promise.all([
      declineLead(one, lead, { reason: "Fees or cost" }),
      declineLead(other, lead, { reason: "School decision" }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: "lead-closed" }])
  })

  test("a Declined lead is then read-only", async () => {
    const staff = await signedIn(ADMISSIONS)
    const lead = await newLead()
    await declineLead(staff, lead, { reason: "Enrolled elsewhere" })

    expect(await updateLeadDetails(staff, lead, { className: "STD 5" })).toEqual({ ok: false, error: { kind: "closed" } })
    await expect(
      asSystem((sql) => sql.query("update public.leads set declined_reason = 'Fees or cost' where id = $1", [lead])),
    ).rejects.toThrow("lead_closed")
  })
})

describe("who may decline", () => {
  test("No seat available needs academic_years.manage: Admissions Staff are refused, the Manager is not", async () => {
    const [refused, allowed] = await Promise.all([newLead(), newLead()])

    expect(await declineLead(await signedIn(ADMISSIONS), refused, { reason: "No seat available" })).toEqual({
      ok: false,
      error: "forbidden",
    })
    expect(await read(refused)).toMatchObject({ status: "Visited", declined_reason: null })
    expect(await declineLead(await signedIn(MANAGER), allowed, { reason: "No seat available" })).toEqual({ ok: true, data: null })
  })

  test("refuses the Accountant, a role without leads.decline, the secret key and visitors who are not signed in", async () => {
    const lead = await newLead()
    const viewer = await createThrowawayStaff(["leads.view", "leads.edit", "academic_years.manage"])
    const callers = {
      accountant: await signedIn(ACCOUNTANT),
      viewer: await signedIn(viewer),
      secret: secretClient(),
      anon: anonClient(),
    }

    for (const [who, caller] of Object.entries(callers)) {
      expect(await declineLead(caller, lead, { reason: "School decision" }), who).toEqual({ ok: false, error: "forbidden" })
    }
    expect(await read(lead)).toMatchObject({ status: "Visited", declined_reason: null })
  })
})
