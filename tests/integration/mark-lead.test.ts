import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { markLead, type ClosureReason } from "@/lib/services/lead-closure"
import { createLead, type LeadClosure, type LeadStatus } from "@/lib/services/leads"

import { anonClient, asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Marking a lead Inactive or Archived through the lead closure module (#98),
// against local Supabase. Each test marks leads of its own; the seeded ones
// are only read or refused.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

const ARCHIVED = "1ead0000-0000-4000-8000-000000000005"
const DECLINED_AND_ARCHIVED = "1ead0000-0000-4000-8000-000000000084"

type MarkRow = {
  status: LeadStatus
  closure: LeadClosure | null
  closure_reason: ClosureReason | null
  closure_note: string | null
  closed_at: Date | null
  closed_by: string | null
  declined_reason: string | null
}

async function read(leadId: string): Promise<MarkRow> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<MarkRow>(
      `select status, closure, closure_reason, closure_note, closed_at, closed_by, declined_reason
       from public.leads where id = $1`,
      [leadId],
    )
    return rows[0]
  })
}

// A walk-in lead of the test's own: Visited.
async function newLead(): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      // A leading 4 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' numbers.
      contact: { fullName: "Mark Parent", relationship: "Mother", phone: `04${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Mark ${randomUUID().slice(0, 8)}`, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

describe("marking a lead", () => {
  test("refuses an Archived lead any mark, and Inactive marked Inactive again, changing nothing", async () => {
    const staff = await signedIn(MANAGER)
    const lead = await newLead()
    await markLead(staff, lead, { mark: "inactive", reason: "Duplicate record" })
    const inactive = await read(lead)

    expect(await markLead(staff, lead, { mark: "inactive", reason: "Record created in error" })).toEqual({ ok: false, error: "invalid" })
    expect(await read(lead)).toEqual(inactive)

    for (const mark of ["inactive", "archived"] as const) {
      const before = await read(ARCHIVED)
      expect(await markLead(staff, ARCHIVED, { mark, reason: "Duplicate record" }), mark).toEqual({ ok: false, error: "invalid" })
      expect(await read(ARCHIVED), mark).toEqual(before)
    }
    expect(await markLead(staff, DECLINED_AND_ARCHIVED, { mark: "inactive", reason: "Duplicate record" })).toEqual({
      ok: false,
      error: "invalid",
    })
  })

  test("a mark is never removed or moved back outside a reopening", async () => {
    const lead = await newLead()
    await markLead(await signedIn(ADMISSIONS), lead, { mark: "archived", reason: "Duplicate record" })

    for (const change of [
      "closure = null, closure_reason = null",
      "closure = 'Inactive'",
      "closure_reason = 'Record created in error'",
    ]) {
      await expect(asSystem((sql) => sql.query(`update public.leads set ${change} where id = $1`, [lead])), change).rejects.toThrow(
        "lead_closed",
      )
    }
    await (await signedIn(MANAGER)).from("leads").update({ closure: null, closure_reason: null }).eq("id", lead)
    expect(await read(lead)).toMatchObject({ closure: "Archived", closure_reason: "Duplicate record" })
  })

  test("two staff marking the same lead Inactive at once mark it once", async () => {
    const lead = await newLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

    const results = await Promise.all([
      markLead(one, lead, { mark: "inactive", reason: "Duplicate record" }),
      markLead(other, lead, { mark: "inactive", reason: "Record created in error" }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: "invalid" }])
  })

  test("lets only its own update through: later statements in the caller's transaction are guarded as before", async () => {
    const lead = await newLead()

    const answer = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [ADMISSIONS.id])
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: rows[0].user_id, role: "authenticated" }),
      ])
      await sql.query("set local role authenticated")
      await sql.query("select public.mark_lead($1, 'Inactive', 'Duplicate record', null)", [lead])
      await sql.query("reset role")
      await sql.query("select public.set_audit_actor('system')")
      try {
        await sql.query("update public.leads set class_name = 'STD 1' where id = $1", [lead])
        return "changed"
      } catch (error) {
        return (error as Error).message
      }
    })
    expect(answer).toBe("lead_closed")
  })
})

describe("who may mark a lead", () => {
  test("Admissions Staff and the Manager may; the Accountant, a role without leads.close, the secret key and anon may not", async () => {
    const lead = await newLead()
    const viewer = await createThrowawayStaff(["leads.view", "leads.edit", "leads.decline"])
    const callers = {
      accountant: await signedIn(ACCOUNTANT),
      viewer: await signedIn(viewer),
      secret: secretClient(),
      anon: anonClient(),
    }

    for (const [who, caller] of Object.entries(callers)) {
      expect(await markLead(caller, lead, { mark: "archived", reason: "Duplicate record" }), who).toEqual({ ok: false, error: "forbidden" })
    }
    expect(await read(lead)).toMatchObject({ closure: null })
  })
})
