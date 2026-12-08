import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, onTestFinished, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { decideDiscount, requestDiscount } from "@/lib/services/discounts"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { getHomeActivity } from "@/lib/services/home-activity"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import { recordPayment } from "@/lib/services/school-fee-payments"

import { agentWithLogin } from "../support/agent-students"
import { actAsStaff, anonClient, asSystem, createThrowawayStaff, inOneSnapshot, signedIn } from "../support/db"
import { claimFeeYear } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER } from "../support/fixtures"

// Home's Activity log by day (prototype HVYEGfBB17CBXUgsa3Byps v2):
// home_activity against local Supabase, read as each role, and the three
// steps it takes (#431, #432, #433). Every row a test looks for is one it
// made; the log is the whole school's, so tests running alongside add rows of
// their own, and a test only ever looks for its own ids. Reads take every
// page in one snapshot.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

type Row = { kind: string; id: string; all_day: boolean; dated: boolean; waiting: boolean; at: string } & Record<string, unknown>
type Activity = { total: number; rows: Row[] }

// Every page of `day`'s log as `staffId` sees it, read in one snapshot.
async function activityAs(staffId: string, day = today): Promise<Activity> {
  return inOneSnapshot(async (sql) => {
    await actAsStaff(sql, staffId)
    return everyPage(sql, day)
  })
}

async function everyPage(sql: Client, day: string): Promise<Activity> {
  const first = await sql.query<{ a: Activity }>("select public.home_activity($1::date, 0, 100) as a", [day])
  const { total } = first.rows[0].a
  const rows = [...first.rows[0].a.rows]
  if (total > 100) {
    const rest = await sql.query<{ a: Activity }>(
      "select public.home_activity($2::date, o, 100) as a from generate_series(100, $1 - 1, 100) o order by o",
      [total, day],
    )
    for (const page of rest.rows) rows.push(...page.a.rows)
  }
  return { total, rows }
}

const mine = (activity: Activity, ids: string[]) => activity.rows.filter((row) => ids.includes(row.id))

// A leading 04 keeps these clear of the seeded numbers and the other files'.
const phone = () => `04${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
const word = () => `H${randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "a")}`

async function walkIn(name = `Activity ${word()}`) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: `Walk Parent ${word()}`, relationship: "Father", phone: phone() } },
    student: { fullName: name, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

async function passed(leadId: string) {
  const admissions = await signedIn(ADMISSIONS)
  const registered = await registerForInterview(admissions, leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const recorded = await recordInterviewResult(admissions, registered.data.interviewId, { interviewDate: today, result: "Passed", score: 78 })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  return registered.data.interviewId
}

const plusDays = (days: number) => tanzaniaToday(new Date(Date.now() + days * DAY))

const amounts = (firstDue: string): FeeAmounts => ({
  bands: {
    nursery: { day: 1_100_000, boarding: 3_000_000 },
    primary_lower: { day: 2_000_000, boarding: 3_000_000 },
    primary_upper: { day: 2_100_000, boarding: 3_300_000 },
    secondary: { day: 2_800_000, boarding: 4_300_000 },
  },
  split: { first: 40, second: 40, third: 20 },
  dueDates: { first: firstDue, second: plusDays(120), third: plusDays(180) },
  minimumDeposit: 300_000,
  preFormOne: { day: 450_000, boarding: 580_000 },
})

// A claimed year with a schedule whose first instalment falls on `firstDue`.
async function feeYear(firstDue = "2026-11-01") {
  const claim = await claimFeeYear()
  onTestFinished(claim.release)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, amounts(firstDue))
  if (!saved.ok) throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`)
  return claim.year
}

// A Passed lead in a year with a schedule, so payments can be recorded.
async function payableLead(year?: number) {
  const feeYearNow = year ?? (await feeYear())
  const leadId = await walkIn()
  await passed(leadId)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [leadId, feeYearNow]))
  return leadId
}

async function pay(leadId: string, amount: number) {
  const recorded = await recordPayment(await signedIn(ACCOUNTANT), leadId, { type: "initial_deposit", amount, paidOn: today }, randomUUID())
  if (!recorded.ok) throw new Error(`payment failed: ${recorded.error}`)
  return recorded.data.paymentId
}

async function discount(leadId: string, kind: "staff_child" | "qualified_orphan", note = "Asked at the desk.") {
  const request = await requestDiscount(await signedIn(ADMISSIONS), leadId, kind, note, randomUUID())
  if (!request.ok) throw new Error(`request failed: ${JSON.stringify(request.error)}`)
  return request.data
}

// A pending Sibling request, written straight in: the request form's own
// checks (a Family, the fathers' names) are other files' tests.
async function siblingRequest(leadId: string, siblingOf: string | null = null, note = "Brother in STD 5.") {
  return asSystem(async (sql) => {
    await sql.query("set local session_replication_role = replica")
    const { rows } = await sql.query<{ id: string }>(
      `with g as (insert into public.sibling_groups (cause) values ('lead_created') returning id)
       insert into public.discount_requests (lead_id, kind, note, requested_by, request_id, group_id, sibling_of_lead_id)
       select $1, 'sibling', $2, $3, gen_random_uuid(), g.id, $4 from g returning id`,
      [leadId, note, ADMISSIONS.id, siblingOf],
    )
    return rows[0].id
  })
}

async function refuseSibling(requestId: string) {
  await asSystem(async (sql) => {
    await sql.query("set local session_replication_role = replica")
    await sql.query(
      "update public.discount_requests set state = 'refused', decided_by = $2, decided_at = now(), refusal_reason = 'No proof.' where id = $1",
      [requestId, MANAGER.id],
    )
  })
}

describe("what each role sees", () => {
  test("leads.view alone sees no payment; a role that sees no school sees nothing; a deactivated member, an agent and anon are refused", async () => {
    const feeLead = await payableLead()
    const paymentId = await pay(feeLead, 350_000)
    const leadsOnly = await createThrowawayStaff(["leads.view"])
    const asLeadsOnly = await activityAs(leadsOnly.id)
    expect(mine(asLeadsOnly, [paymentId])).toEqual([])
    expect(asLeadsOnly.rows.some((row) => ["fee_paid", "refund", "instalment_due"].includes(row.kind))).toBe(false)

    const noSchool = await createThrowawayStaff(["payments.view"], { noSchool: true })
    expect(await activityAs(noSchool.id)).toEqual({ total: 0, rows: [] })
    expect(await getHomeActivity(await signedIn(noSchool), today, 1)).toMatchObject({ ok: true, data: { rows: [], total: 0 } })
    await expect(activityAs(DEACTIVATED.id)).rejects.toThrow("not_permitted")
    const agent = await agentWithLogin()
    const asAgent = await (await signedIn(agent)).rpc("home_activity", { day: today, row_offset: 0, row_limit: 10 })
    expect(asAgent.error?.message).toBe("not_permitted")
    const asAnon = await anonClient().rpc("home_activity", { day: today, row_offset: 0, row_limit: 10 })
    expect(asAnon.error?.code).toBe("42501")
  })
})

describe("#431 Remind the manager", () => {
  test("refuses a Sibling request, a decided one, an unknown one, staff without leads.edit, a role that sees no school, and anon", async () => {
    const admissions = await signedIn(ADMISSIONS)
    const sibling = await siblingRequest(await walkIn())
    expect((await admissions.rpc("remind_discount_manager", { request_id: sibling })).error?.message).toBe("wrong_kind")
    const decided = await discount(await walkIn(), "staff_child")
    expect((await decideDiscount(await signedIn(MANAGER), decided, { decision: "grant" })).ok).toBe(true)
    expect((await admissions.rpc("remind_discount_manager", { request_id: decided })).error?.message).toBe("decided")
    expect((await admissions.rpc("remind_discount_manager", { request_id: randomUUID() })).error?.message).toBe("not_found")

    const pending = await discount(await walkIn(), "staff_child")
    expect((await (await signedIn(ACCOUNTANT)).rpc("remind_discount_manager", { request_id: pending })).error?.message).toBe("forbidden")
    const editOnly = await createThrowawayStaff(["leads.edit"], { noSchool: true })
    expect((await (await signedIn(editOnly)).rpc("remind_discount_manager", { request_id: pending })).error?.message).toBe("no_access")
    expect((await anonClient().rpc("remind_discount_manager", { request_id: pending })).error?.code).toBe("42501")
    expect(mine(await activityAs(MANAGER.id), [pending])).toMatchObject([{ reminded_at: null }])
  })
})

describe("#432 Ask the parents for proof", () => {
  test("refuses a template that is not the channel's, another kind, a decided request, staff who may not ask, and anon", async () => {
    const requestId = await siblingRequest(await walkIn())
    const admissions = await signedIn(ADMISSIONS)
    for (const [channel, template_id, field] of [
      ["sms", "whatsapp_sibling_proof_v1", "template_id"],
      ["email", "email_sibling_proof_v1", "channel"],
    ] as const) {
      const { error } = await admissions.rpc("record_sibling_proof_ask", { request_id: requestId, channel, template_id })
      expect(error?.message).toBe("invalid")
      expect(JSON.parse(error?.details ?? "{}")).toEqual({ field })
    }
    const staffChild = await discount(await walkIn(), "staff_child")
    expect((await admissions.rpc("sibling_proof_draft", { request_id: staffChild })).error?.message).toBe("wrong_kind")
    expect(
      (await admissions.rpc("record_sibling_proof_ask", { request_id: staffChild, channel: "sms", template_id: "sms_sibling_proof_v1" })).error?.message,
    ).toBe("wrong_kind")

    const accountant = await signedIn(ACCOUNTANT)
    expect((await accountant.rpc("sibling_proof_draft", { request_id: requestId })).error?.message).toBe("forbidden")
    expect(
      (await accountant.rpc("record_sibling_proof_ask", { request_id: requestId, channel: "sms", template_id: "sms_sibling_proof_v1" })).error?.message,
    ).toBe("forbidden")
    expect((await anonClient().rpc("sibling_proof_draft", { request_id: requestId })).error?.code).toBe("42501")

    await refuseSibling(requestId)
    expect((await admissions.rpc("sibling_proof_draft", { request_id: requestId })).error?.message).toBe("decided")
  })
})

describe("#433 Announce in group", () => {
  test("refuses staff without leads.edit and payments.view, a bad channel or template, an unknown payment, and anon", async () => {
    const lead = await payableLead()
    const paymentId = await pay(lead, 400_000)
    const ask = { payment_id: paymentId, channel: "copy", template_id: "fee_announcement_v1" }
    expect((await (await signedIn(ACCOUNTANT)).rpc("record_fee_announcement", ask)).error?.message).toBe("forbidden")
    const editOnly = await createThrowawayStaff(["leads.view", "leads.edit"])
    expect((await (await signedIn(editOnly)).rpc("record_fee_announcement", ask)).error?.message).toBe("forbidden")
    expect((await anonClient().rpc("record_fee_announcement", ask)).error?.code).toBe("42501")

    const admissions = await signedIn(ADMISSIONS)
    for (const [channel, template_id, field] of [
      ["sms", "fee_announcement_v1", "channel"],
      ["copy", "fee_announcement_v2", "template_id"],
    ] as const) {
      const { error } = await admissions.rpc("record_fee_announcement", { payment_id: paymentId, channel, template_id })
      expect(error?.message).toBe("invalid")
      expect(JSON.parse(error?.details ?? "{}")).toEqual({ field })
    }
    expect((await admissions.rpc("record_fee_announcement", { ...ask, payment_id: randomUUID() })).error?.message).toBe("not_found")
  })
})
