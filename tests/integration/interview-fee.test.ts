import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadInterviews, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"

import { asSystem, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"

// Marking the interview fee Paid or Not Paid through the interview module,
// against local Supabase. Each test registers a lead of its own; the seeded
// ones are only read.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

// A lead of the test's own, Visited and registered for interview, with no
// result yet and its fee Not Paid.
async function registeredLead() {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      // A leading 6 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' 07 numbers.
      contact: { fullName: "Fee Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Candidate ${randomUUID().slice(0, 8)}`, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return { leadId: created.data.leadId, interviewId: registered.data.interviewId }
}

type Stored = { fee_status: string; locked_amount: number | null; locked_discount_applied?: boolean | null; result?: string | null }

async function stored(interviewId: string): Promise<Stored> {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<Stored>("select fee_status::text, locked_amount, locked_discount_applied, result::text from public.interviews where id = $1", [
          interviewId,
        ])
      ).rows[0],
  )
}

// Signs `sql`'s transaction in as a staff member, as their browser session
// would reach the database.
async function actAs(sql: Client, person: FixtureStaff) {
  const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [person.id])
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: rows[0].user_id, role: "authenticated" })])
  await sql.query("set local role authenticated")
}

// A test-only stand-in for slice 4's expected_interview_amount, answering as
// it will for a lead with an Approved agent's Referral code. Only `sql`'s
// transaction sees it, and rolling that back restores Wave 0's function, so
// tests running alongside never do.
async function discountedFee(sql: Client) {
  await sql.query(`
    create or replace function public.expected_interview_amount(lead_id uuid, out amount integer, out discount_applied boolean)
    language plpgsql stable security definer set search_path = '' as $$
    begin
        amount := 40000;
        discount_applied := true;
    end;
    $$`)
}

describe("marking the interview fee Paid", () => {
  test("keeps the locked amount when what the fee comes to changes, and relocks at the new amount after Not Paid", async () => {
    const { interviewId } = await registeredLead()
    expect((await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")).ok).toBe(true)

    const seen = await inRolledBackTransaction(async (sql) => {
      await discountedFee(sql)
      await actAs(sql, ACCOUNTANT)
      const fee = async () =>
        (await sql.query<Stored>("select fee_status::text, locked_amount, locked_discount_applied from public.interviews where id = $1", [interviewId])).rows[0]
      const set = async (status: string) =>
        (await sql.query<{ answer: Record<string, unknown> }>("select public.set_interview_fee_status($1, $2) as answer", [interviewId, status]))
          .rows[0].answer

      const expected = (await sql.query("select amount, discount_applied from public.expected_interview_amount($1)", [
        (await sql.query("select lead from public.interviews where id = $1", [interviewId])).rows[0].lead,
      ])).rows[0]
      const whilePaid = await fee()
      const unlocked = await set("Not Paid")
      const afterUnlock = await fee()
      const relocked = await set("Paid")
      const afterRelock = await fee()
      return { expected, whilePaid, unlocked, afterUnlock, relocked, afterRelock }
    })

    // The fee now comes to TZS 40,000, but what was paid stays at 50,000.
    expect(seen.expected).toEqual({ amount: 40000, discount_applied: true })
    expect(seen.whilePaid).toEqual({ fee_status: "Paid", locked_amount: 50000, locked_discount_applied: false })
    // Not Paid releases the lock, and the next Paid takes the fee as it is then.
    expect(seen.unlocked).toMatchObject({ fee_status: "Not Paid", locked_amount: null })
    expect(seen.afterUnlock).toEqual({ fee_status: "Not Paid", locked_amount: null, locked_discount_applied: null })
    expect(seen.relocked).toEqual({ interview_id: interviewId, fee_status: "Paid", locked_amount: 40000, discount_applied: true })
    expect(seen.afterRelock).toEqual({ fee_status: "Paid", locked_amount: 40000, locked_discount_applied: true })
    // The stand-in went with the rollback.
    expect(await stored(interviewId)).toMatchObject({ fee_status: "Paid", locked_amount: 50000 })
  })

  test("an Approved code's unpaid fee comes to TZS 40,000, and one Paid at the old TZS 30,000 keeps it", async () => {
    const { leadId, interviewId } = await registeredLead()
    await asSystem((sql) => sql.query("update public.leads set referral_code = 'BJN-402' where id = $1", [leadId]))
    const staff = await signedIn(ADMISSIONS)
    expect(await getLeadInterviews(staff, leadId)).toMatchObject({
      ok: true,
      data: [{ feeStatus: "Not Paid", amount: 40000, discountApplied: true }],
    })

    // Paid before the discount changed: the locked amount stands.
    await asSystem((sql) =>
      sql.query("update public.interviews set fee_status = 'Paid', locked_amount = 30000, locked_discount_applied = true where id = $1", [
        interviewId,
      ]),
    )
    expect(await getLeadInterviews(staff, leadId)).toMatchObject({
      ok: true,
      data: [{ feeStatus: "Paid", amount: 30000, discountApplied: true }],
    })
  })
})

describe("who may mark the interview fee", () => {
  test("a closed lead is refused", async () => {
    const { leadId, interviewId } = await registeredLead()
    await asSystem((sql) => sql.query("update public.leads set closure = 'Inactive', closure_reason = 'Duplicate record' where id = $1", [leadId]))

    expect(await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")).toEqual({ ok: false, error: "lead_closed" })
    expect(await stored(interviewId)).toMatchObject({ fee_status: "Not Paid", locked_amount: null })
  })

  test("Admissions Staff and the Manager are refused by the database itself", async () => {
    const { interviewId } = await registeredLead()
    for (const person of [ADMISSIONS, MANAGER]) {
      const client = await signedIn(person)
      expect(await setInterviewFeeStatus(client, interviewId, "paid"), person.name).toEqual({ ok: false, error: "forbidden" })
      // The same call straight to the database, past any screen.
      const direct = await client.rpc("set_interview_fee_status", { interview_id: interviewId, fee_status: "Paid" })
      expect(direct.error?.message, person.name).toBe("not_permitted")
    }
    expect(await stored(interviewId)).toMatchObject({ fee_status: "Not Paid", locked_amount: null })
  })
})
