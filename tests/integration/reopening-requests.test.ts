import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { declineLead } from "@/lib/services/lead-closure"
import { createLead } from "@/lib/services/leads"
import {
  raiseReopeningRequest,
  withdrawReopeningRequest,
  type ReopeningSource,
} from "@/lib/services/reopening-requests"

import { anonClient, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SECOND_MANAGER } from "../support/fixtures"

// Raising and withdrawing a Reopening request (#99), against local Supabase.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

type RequestRow = {
  lead_id: string
  source: ReopeningSource
  reason: string
  state: string
  requested_by: string
  requested_at: Date
  decided_by: string | null
  decided_at: Date | null
}

async function requestsOn(leadId: string): Promise<RequestRow[]> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<RequestRow>(
      `select lead_id, source, reason, state, requested_by, requested_at, decided_by, decided_at
       from public.reopening_requests where lead_id = $1 order by requested_at`,
      [leadId],
    )
    return rows
  })
}

// An open walk-in lead of the test's own: Visited.
async function openLead(): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      // A leading 4 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' numbers.
      contact: { fullName: "Reopen Parent", relationship: "Father", phone: `04${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Reopen ${randomUUID().slice(0, 8)}`, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

async function declinedLead(): Promise<string> {
  const lead = await openLead()
  const declined = await declineLead(await signedIn(ADMISSIONS), lead, { reason: "Family changed plans" })
  if (!declined.ok) throw new Error(`setup failed: ${declined.error}`)
  return lead
}

async function raised(result: Awaited<ReturnType<typeof raiseReopeningRequest>>): Promise<string> {
  if (!result.ok) throw new Error(`raise failed: ${JSON.stringify(result.error)}`)
  return result.data
}

describe("raising a reopening request", () => {
  test("refuses an open lead as lead-open, writing nothing", async () => {
    const lead = await openLead()
    expect(await raiseReopeningRequest(await signedIn(ADMISSIONS), lead, { reason: "Back again.", source: "lead" })).toEqual({
      ok: false,
      error: { kind: "lead-open" },
    })
    expect(await requestsOn(lead)).toEqual([])
  })

  test("two requests raised at once end with one request and one already-pending", async () => {
    const lead = await declinedLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

    const results = await Promise.all([
      raiseReopeningRequest(one, lead, { reason: "From the front desk.", source: "duplicate_match" }),
      raiseReopeningRequest(other, lead, { reason: "From the lead screen.", source: "lead" }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([
      { ok: false, error: { kind: "already-pending", requestedBy: expect.any(String), requestedAt: expect.any(String) } },
    ])
    expect(await requestsOn(lead)).toHaveLength(1)
  })
})

describe("withdrawing a reopening request", () => {
  test("only the requester may withdraw, and only while it is Pending", async () => {
    const lead = await declinedLead()
    const requester = await signedIn(ADMISSIONS)
    const request = await raised(await raiseReopeningRequest(requester, lead, { reason: "Back again.", source: "lead" }))

    for (const colleague of [MANAGER, SECOND_MANAGER]) {
      expect(await withdrawReopeningRequest(await signedIn(colleague), request), colleague.name).toEqual({
        ok: false,
        error: "not-requester",
      })
    }
    expect(await requestsOn(lead)).toMatchObject([{ state: "pending" }])

    expect(await withdrawReopeningRequest(requester, request)).toEqual({ ok: true, data: null })
    const [row] = await requestsOn(lead)
    expect(row).toMatchObject({ state: "withdrawn", decided_by: ADMISSIONS.id })
    expect(Date.now() - row.decided_at!.getTime()).toBeLessThan(60_000)

    expect(await withdrawReopeningRequest(requester, request)).toEqual({ ok: false, error: "not-pending" })
  })
})

describe("who may raise and withdraw", () => {
  test("refuses the Accountant, a role without leads.create or leads.edit, the secret key and visitors who are not signed in", async () => {
    const lead = await declinedLead()
    const viewer = await createThrowawayStaff(["leads.view", "leads.decline", "reopenings.approve"])
    const callers = {
      accountant: await signedIn(ACCOUNTANT),
      viewer: await signedIn(viewer),
      secret: secretClient(),
      anon: anonClient(),
    }

    for (const [who, caller] of Object.entries(callers)) {
      expect(await raiseReopeningRequest(caller, lead, { reason: "Back again.", source: "lead" }), who).toEqual({
        ok: false,
        error: { kind: "forbidden" },
      })
    }
    expect(await requestsOn(lead)).toEqual([])

    const request = await raised(await raiseReopeningRequest(await signedIn(ADMISSIONS), lead, { reason: "Back again.", source: "lead" }))
    for (const [who, caller] of Object.entries(callers)) {
      expect(await withdrawReopeningRequest(caller, request), who).toEqual({ ok: false, error: "forbidden" })
    }
    expect(await requestsOn(lead)).toMatchObject([{ state: "pending" }])
  })

  test("nobody writes the table directly: not staff, not the secret key", async () => {
    const lead = await declinedLead()
    const row = { lead_id: lead, source: "lead", reason: "Straight in.", requested_by: ADMISSIONS.id }

    for (const [who, caller] of Object.entries({ staff: await signedIn(ADMISSIONS), secret: secretClient(), anon: anonClient() })) {
      const { error } = await caller.from("reopening_requests").insert(row)
      expect(error, who).not.toBeNull()
    }
    expect(await requestsOn(lead)).toEqual([])
  })
})
