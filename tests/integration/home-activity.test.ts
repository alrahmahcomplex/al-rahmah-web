import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, onTestFinished, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { decideDiscount, requestDiscount } from "@/lib/services/discounts"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordFollowUp } from "@/lib/services/follow-ups"
import { getHomeActivity } from "@/lib/services/home-activity"
import { releaseResult } from "@/lib/services/result-release"
import { recordInterviewResult, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead, recordVisit } from "@/lib/services/leads"
import { markReApplicationReviewed } from "@/lib/services/re-applications"
import { adjustPayment } from "@/lib/services/payment-adjustments"
import { recordPayment } from "@/lib/services/school-fee-payments"

import { agentWithLogin } from "../support/agent-students"
import { actAsStaff, anonClient, asStaffActor, asSystem, createThrowawayStaff, inOneSnapshot, secretClient, signedIn } from "../support/db"
import { claimFeeYear } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Home's Activity log by day (prototype HVYEGfBB17CBXUgsa3Byps v2):
// home_activity against local Supabase, read as each role, and the three
// steps it takes (#431, #432, #433). Every row a test looks for is one it
// made; the log is the whole school's, so tests running alongside add rows of
// their own, and a test only ever looks for its own ids. Reads take every
// page in one snapshot.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const tomorrow = tanzaniaToday(new Date(Date.now() + DAY))
const thisYear = Number(today.slice(0, 4))
// Today's first moment in Tanzania (UTC+3), as an instant.
const dayStart = new Date(`${today}T00:00:00+03:00`)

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
const kindsFor = (activity: Activity, leadId: string) =>
  activity.rows.filter((row) => row.lead_id === leadId).map((row) => row.kind)

// A leading 04 keeps these clear of the seeded numbers and the other files'.
const phone = () => `04${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
const word = () => `H${randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "a")}`

// One Admission form; returns each child's lead id and the form's key.
async function formSent(children: { name: string; className?: "KG 1" | "STD 4" }[], parentPhone = phone()) {
  const submissionKey = randomUUID()
  const sent = await submitAdmissionForm(secretClient(), {
    submissionKey,
    parent: { fullName: `Activity Parent ${word()}`, relationship: "Mother", phone: parentPhone },
    children: children.map((c) => ({ fullName: c.name, className: c.className ?? "KG 1", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" as const })),
  })
  if (!sent.ok) throw new Error(`form failed: ${JSON.stringify(sent.error)}`)
  const ids = await asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string; admission_number: string }>(
      "select id, admission_number from public.leads where admission_number = any($1::text[])",
      [sent.data.map((o) => o.admissionNumber)],
    )
    return sent.data.map((o) => rows.find((r) => r.admission_number === o.admissionNumber)!.id)
  })
  return { leadIds: ids, submissionKey, parentPhone }
}

// Moves a form and its children back to `at`, as if sent then. Triggers are
// off for the one transaction, since a lead's creation time never changes.
async function sentAt(submissionKey: string, leadIds: string[], at: Date) {
  await asSystem(async (sql) => {
    await sql.query("set local session_replication_role = replica")
    await sql.query("update public.admission_submissions set created_at = $2 where submission_key = $1", [submissionKey, at])
    await sql.query("update public.leads set created_at = $2 where id = any($1::uuid[])", [leadIds, at])
  })
}

async function childName(leadId: string) {
  return asSystem(async (sql) => (await sql.query<{ student_name: string }>("select student_name from public.leads where id = $1", [leadId])).rows[0].student_name)
}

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

// Moves a payment's recording back to `at`.
async function recordedAt(paymentId: string, at: Date) {
  await asSystem(async (sql) => {
    await sql.query("set local session_replication_role = replica")
    await sql.query("update public.school_fee_payments set recorded_at = $2 where id = $1", [paymentId, at])
  })
}

async function followUpDue(leadId: string, dueOn: string, note: string | null = null) {
  return asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string }>("insert into public.follow_ups (lead_id, due_on, note) values ($1, $2, $3) returning id", [
      leadId,
      dueOn,
      note,
    ])
    return rows[0].id
  })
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

// Announcing began two days ago, so a payment from yesterday can wait.
async function announcingSinceTwoDaysAgo() {
  await asSystem((sql) => sql.query("update public.fee_announcements_start set since = least(since, $1)", [new Date(dayStart.getTime() - 2 * DAY)]))
}

describe("what each role sees", () => {
  test("the Manager sees each kind with names and amounts, and no phone number", async () => {
    const form = await formSent([{ name: `${word()} Form Child` }])
    const discountLead = await walkIn()
    const requestId = await discount(discountLead, "staff_child", "Staff ID seen at the desk.")
    const feeLead = await payableLead()
    const paymentId = await pay(feeLead, 600_000)
    const callLead = await walkIn()
    const followUpId = await followUpDue(callLead, tanzaniaToday(new Date(Date.now() - 9 * DAY)), "Book the interview.")
    // The same child sent again from the same phone is a re-application.
    const returning = await formSent([{ name: `${word()} Returning Child` }])
    await formSent([{ name: await childName(returning.leadIds[0]), className: "STD 4" }], returning.parentPhone)
    const [reApplication] = await asSystem(async (sql) =>
      (await sql.query<{ id: string }>("select id from public.re_applications where lead_id = $1", [returning.leadIds[0]])).rows,
    )

    const seen = await activityAs(MANAGER.id)
    expect(mine(seen, [form.leadIds[0]])).toMatchObject([
      { kind: "new_application", waiting: false, student_name: expect.stringContaining("Form Child"), class_name: "KG 1", referral_code: null, called_at: null },
    ])
    expect(mine(seen, [requestId])).toMatchObject([
      {
        kind: "discount_request",
        waiting: false,
        discount: "staff_child",
        state: "pending",
        note: "Staff ID seen at the desk.",
        requested_by: ADMISSIONS.name,
        reminded_at: null,
        asked_at: null,
      },
    ])
    expect(mine(seen, [paymentId])).toMatchObject([
      { kind: "fee_paid", payment_type: "initial_deposit", amount: 600_000, recorded_by: ACCOUNTANT.name, first: true, open: true, announced_at: null },
    ])
    expect(mine(seen, [followUpId])).toMatchObject([{ kind: "call_back", waiting: true, dated: true, note: "Book the interview.", relationship: "Father" }])
    expect(mine(seen, [reApplication.id])).toMatchObject([
      { kind: "re_application", class_name: "KG 1", asked_class: "STD 4", differing_fields: expect.arrayContaining(["class_name"]), reviewed_at: null },
    ])
    // A walk-in registered at the desk is checked in.
    expect(kindsFor(seen, callLead)).toContain("checked_in")
    // Nothing about Marketing Agents, staff or settings.
    expect(seen.rows.some((row) => ["agent_claim", "sign_in_removed"].includes(row.kind))).toBe(false)
    expect(JSON.stringify(seen.rows.filter((row) => [callLead, discountLead, feeLead].includes(row.lead_id as string)))).not.toMatch(/phone/)
  })

  test("leads.view alone sees no payment; payments.view alone, no permission, a deactivated member, an agent and anon are refused", async () => {
    const feeLead = await payableLead()
    const paymentId = await pay(feeLead, 350_000)
    const leadsOnly = await createThrowawayStaff(["leads.view"])
    const asLeadsOnly = await activityAs(leadsOnly.id)
    expect(mine(asLeadsOnly, [paymentId])).toEqual([])
    expect(asLeadsOnly.rows.some((row) => ["fee_paid", "refund", "instalment_due"].includes(row.kind))).toBe(false)

    for (const permissions of [["payments.view"], []]) {
      const member = await createThrowawayStaff(permissions)
      const answer = await (await signedIn(member)).rpc("home_activity", { day: today, row_offset: 0, row_limit: 10 })
      expect(answer.error?.message).toBe("not_permitted")
      expect(await getHomeActivity(await signedIn(member), today, 1)).toEqual({ ok: false, error: "forbidden" })
    }
    await expect(activityAs(DEACTIVATED.id)).rejects.toThrow("not_permitted")
    const agent = await agentWithLogin()
    const asAgent = await (await signedIn(agent)).rpc("home_activity", { day: today, row_offset: 0, row_limit: 10 })
    expect(asAgent.error?.message).toBe("not_permitted")
    const asAnon = await anonClient().rpc("home_activity", { day: today, row_offset: 0, row_limit: 10 })
    expect(asAnon.error?.code).toBe("42501")
  })

  test("the Super Admin reads the log", async () => {
    const lead = await walkIn()
    expect(kindsFor(await activityAs(SUPER_ADMIN.id), lead)).toContain("checked_in")
  })
})

describe("days", () => {
  test("a day after today, or no day, is refused", async () => {
    const manager = await signedIn(MANAGER)
    for (const day of [tomorrow, null]) {
      const { error } = await manager.rpc("home_activity", { day, row_offset: 0, row_limit: 10 })
      expect(error?.message).toBe("invalid")
      expect(JSON.parse(error?.details ?? "{}")).toEqual({ field: "day" })
    }
    expect(await getHomeActivity(manager, tomorrow, 1)).toEqual({ ok: false, error: "invalid_day" })
  })

  test("a form sent yesterday is that day's new application and today's expected family; a week back is the edge", async () => {
    const before = await formSent([{ name: `${word()} Before Edge` }])
    const after = await formSent([{ name: `${word()} After Edge` }])
    const tooOld = await formSent([{ name: `${word()} Too Old` }])
    const weekEdge = await formSent([{ name: `${word()} Week Edge` }])
    await sentAt(weekEdge.submissionKey, weekEdge.leadIds, new Date(dayStart.getTime() - 7 * DAY))
    await sentAt(before.submissionKey, before.leadIds, new Date(dayStart.getTime() - 1000))
    await sentAt(after.submissionKey, after.leadIds, dayStart)
    await sentAt(tooOld.submissionKey, tooOld.leadIds, new Date(dayStart.getTime() - 7 * DAY - 1000))

    const seen = await activityAs(ADMISSIONS.id)
    expect(mine(seen, [before.submissionKey])).toMatchObject([
      { kind: "expected", all_day: true, sent_on: yesterday, children: [{ lead_id: before.leadIds[0] }] },
    ])
    expect(kindsFor(seen, before.leadIds[0])).toEqual([])
    expect(mine(seen, [after.leadIds[0]])).toMatchObject([{ kind: "new_application" }])
    expect(mine(seen, [tooOld.submissionKey])).toEqual([])
    expect(mine(seen, [weekEdge.submissionKey])).toMatchObject([{ kind: "expected" }])

    const onYesterday = await activityAs(ADMISSIONS.id, yesterday)
    expect(mine(onYesterday, [before.leadIds[0]])).toMatchObject([{ kind: "new_application", waiting: false }])
    expect(mine(onYesterday, [before.submissionKey, after.leadIds[0]])).toEqual([])
  })

  test("a call back due yesterday is yesterday's, and still waits on today; one due tomorrow shows on neither", async () => {
    const lead = await walkIn()
    const due = { yesterday: await followUpDue(lead, yesterday), today: await followUpDue(lead, today), tomorrow: await followUpDue(lead, tomorrow) }
    const seen = await activityAs(ADMISSIONS.id)
    expect(mine(seen, [due.today])).toMatchObject([{ kind: "call_back", waiting: false, dated: true, due_on: today }])
    expect(mine(seen, [due.yesterday])).toMatchObject([{ kind: "call_back", waiting: true }])
    expect(mine(seen, [due.tomorrow])).toEqual([])
    expect(mine(await activityAs(ADMISSIONS.id, yesterday), [due.yesterday])).toMatchObject([{ kind: "call_back", waiting: false }])
  })

  test("a call back made later stays on the day it was due, saying who called, and leaves today", async () => {
    const lead = await walkIn()
    const dueYesterday = await followUpDue(lead, yesterday)
    const called = await recordFollowUp(await signedIn(ADMISSIONS), lead, {
      followUpId: dueYesterday,
      comment: "Called back as planned.",
      method: "Phone call",
      contactedBy: ADMISSIONS.id,
      contactedAt: new Date().toISOString(),
      outcome: { kind: "next_date", dueOn: tomorrow },
    })
    if (!called.ok) throw new Error(`call failed: ${JSON.stringify(called.error)}`)
    expect(mine(await activityAs(ADMISSIONS.id), [dueYesterday])).toEqual([])
    expect(mine(await activityAs(ADMISSIONS.id, yesterday), [dueYesterday])).toMatchObject([
      { kind: "call_back", waiting: false, called_by: ADMISSIONS.name, called_at: expect.any(String) },
    ])
  })

  test("a record that comes back to Visited from a later status is not a check-in", async () => {
    const form = await formSent([{ name: `${word()} Back To Visited` }])
    const lead = form.leadIds[0]
    expect((await recordVisit(await signedIn(ADMISSIONS), lead, today)).ok).toBe(true)
    // As a reopened Declined record, or an Enrolled one whose payment was voided, comes back.
    await asStaffActor(MANAGER.id, (sql) => sql.query("update public.leads set status = 'Interviewed' where id = $1", [lead]))
    await asStaffActor(MANAGER.id, (sql) => sql.query("update public.leads set status = 'Visited' where id = $1", [lead]))
    const checkIns = (await activityAs(MANAGER.id)).rows.filter((row) => row.lead_id === lead && row.kind === "checked_in")
    expect(checkIns).toMatchObject([{ checked_in_by: ADMISSIONS.name }])
  })

  test("a check-in, a call and a seat call are the day's, named by who did them", async () => {
    const form = await formSent([{ name: `${word()} Desk Visit` }])
    expect((await recordVisit(await signedIn(ADMISSIONS), form.leadIds[0], today)).ok).toBe(true)
    const called = await recordFollowUp(await signedIn(ADMISSIONS), form.leadIds[0], {
      followUpId: null,
      comment: "Asked about the interview day.",
      method: "Phone call",
      contactedBy: ADMISSIONS.id,
      contactedAt: new Date().toISOString(),
      outcome: { kind: "next_date", dueOn: tomorrow },
    })
    if (!called.ok) throw new Error(`call failed: ${JSON.stringify(called.error)}`)
    const seatCall = await asSystem(async (sql) => {
      const { rows } = await sql.query<{ id: string }>(
        `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id)
         values ($1, $2, 'orange', 'no_date', $3, gen_random_uuid()) returning id`,
        [form.leadIds[0], thisYear + 1, ADMISSIONS.id],
      )
      return rows[0].id
    })

    const seen = await activityAs(MANAGER.id)
    expect(mine(seen, [form.leadIds[0]])).toMatchObject([{ kind: "new_application", status: "Visited", called_by: ADMISSIONS.name }])
    expect(seen.rows.filter((row) => row.lead_id === form.leadIds[0] && row.kind === "checked_in")).toMatchObject([
      { registered: false, checked_in_by: ADMISSIONS.name },
    ])
    expect(mine(seen, [called.data.recordId])).toMatchObject([
      { kind: "follow_up_logged", method: "Phone call", comment: "Asked about the interview day.", contacted_by: ADMISSIONS.name },
    ])
    expect(mine(seen, [seatCall])).toMatchObject([{ kind: "seat_call", call: "orange", outcome: "no_date", called_by: ADMISSIONS.name }])
    expect(mine(await activityAs(MANAGER.id, yesterday), [called.data.recordId, seatCall])).toEqual([])
  })

  test("a ready result waits until it is sent, then the day shows it sent", async () => {
    const lead = await walkIn()
    const interviewId = await passed(lead)
    expect(mine(await activityAs(ADMISSIONS.id), [interviewId])).toEqual([])
    expect((await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")).ok).toBe(true)
    expect(mine(await activityAs(ADMISSIONS.id), [interviewId])).toMatchObject([
      { kind: "result_ready", dated: true, result: "Passed", score: 78, changed_since_sent: false, interview_date: today },
    ])
    const admissions = await signedIn(ADMISSIONS)
    expect((await releaseResult(admissions, interviewId, "sms", { officePhone: "+255 673 526 644" })).ok).toBe(true)
    const seen = await activityAs(ADMISSIONS.id)
    expect(mine(seen, [interviewId])).toEqual([])
    expect(seen.rows.filter((row) => row.lead_id === lead && row.kind === "result_sent")).toMatchObject([
      { result: "Passed", channel: "sms", sent_by: ADMISSIONS.name },
    ])
    expect((await recordInterviewResult(admissions, interviewId, { interviewDate: today, result: "Passed", score: 81 })).ok).toBe(true)
    expect(mine(await activityAs(ADMISSIONS.id), [interviewId])).toMatchObject([{ kind: "result_ready", score: 81, changed_since_sent: true }])
  })

  test("a decided request stays on its day saying who decided, with a row for the decision", async () => {
    const lead = await walkIn()
    const requestId = await discount(lead, "qualified_orphan", "Letter from the ward office.")
    expect((await decideDiscount(await signedIn(MANAGER), requestId, { decision: "refuse", reason: "No letter came." })).ok).toBe(true)
    const rows = mine(await activityAs(ADMISSIONS.id), [requestId])
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.kind === "discount_request")).toMatchObject({ state: "refused", decided_by: MANAGER.name, waiting: false })
    expect(rows.find((row) => row.kind === "discount_decided")).toMatchObject({ state: "refused", refusal_reason: "No letter came." })
  })

  test("a request pending from yesterday waits on today; once decided it leaves today", async () => {
    const lead = await walkIn()
    const requestId = await discount(lead, "staff_child")
    await asSystem(async (sql) => {
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.discount_requests set requested_at = $2 where id = $1", [requestId, new Date(dayStart.getTime() - 1000)])
    })
    expect(mine(await activityAs(ADMISSIONS.id), [requestId])).toMatchObject([{ kind: "discount_request", waiting: true }])
    expect(mine(await activityAs(ADMISSIONS.id, yesterday), [requestId])).toMatchObject([{ kind: "discount_request", waiting: false }])
    expect((await decideDiscount(await signedIn(MANAGER), requestId, { decision: "grant" })).ok).toBe(true)
    expect(mine(await activityAs(ADMISSIONS.id), [requestId])).toMatchObject([{ kind: "discount_decided", state: "granted" }])
  })

  test("a reviewed re-application says who reviewed it", async () => {
    const returning = await formSent([{ name: `${word()} Reviewed Return` }])
    await formSent([{ name: await childName(returning.leadIds[0]) }], returning.parentPhone)
    const [reApplication] = await asSystem(async (sql) =>
      (await sql.query<{ id: string }>("select id from public.re_applications where lead_id = $1", [returning.leadIds[0]])).rows,
    )
    expect((await markReApplicationReviewed(await signedIn(ADMISSIONS), reApplication.id)).ok).toBe(true)
    expect(mine(await activityAs(MANAGER.id), [reApplication.id])).toMatchObject([{ kind: "re_application", reviewed_by: ADMISSIONS.name }])
  })

  test("only school-fee payments recorded that day show, as adjusted, and never voided, Fee waived or the Pre-Form One fee", async () => {
    const lead = await payableLead()
    const first = await pay(lead, 310_000)
    const second = await pay(lead, 320_000)
    await recordedAt(first, new Date(dayStart.getTime() - 1000))
    const others = await asSystem(async (sql) => {
      const insert = async (type: string, amount: number | null) =>
        (
          await sql.query<{ id: string }>(
            "insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by) values ($1, $2, $3, $4, $5) returning id",
            [lead, type, amount, today, ACCOUNTANT.id],
          )
        ).rows[0].id
      return [await insert("fee_waived", null), await insert("pre_form_one_fee", 450_000)]
    })
    const seen = await activityAs(MANAGER.id)
    expect(mine(seen, [second])).toMatchObject([{ kind: "fee_paid", first: false, seat: null }])
    expect(mine(seen, others)).toEqual([])
    expect(mine(await activityAs(MANAGER.id, yesterday), [first])).toMatchObject([{ kind: "fee_paid", first: true }])

    const accountant = await signedIn(ACCOUNTANT)
    const corrected = await adjustPayment(
      accountant,
      second,
      { reason: "Wrong amount", void: false, type: "first_instalment", amount: 800_000, paidOn: today, note: null },
      randomUUID(),
    )
    expect(corrected.ok).toBe(true)
    expect(mine(await activityAs(MANAGER.id), [second])).toMatchObject([{ payment_type: "first_instalment", amount: 800_000 }])
    expect((await adjustPayment(accountant, second, { reason: "Duplicate entry", void: true, note: null }, randomUUID())).ok).toBe(true)
    expect(mine(await activityAs(MANAGER.id), [second])).toEqual([])
  })

  test("an instalment due that day counts the year's students who still owe it", async () => {
    const year = await feeYear(today)
    const owes = await payableLead(year)
    await pay(owes, 300_000)
    const paidUp = await payableLead(year)
    await pay(paidUp, 900_000)
    // An applicant who has paid nothing is not a student yet.
    await payableLead(year)
    const rows = mine(await activityAs(MANAGER.id), [`${year}:first`])
    expect(rows).toMatchObject([{ kind: "instalment_due", all_day: true, enrollment_year: year, instalment: "first", students: 2, owing: 1 }])
    expect(mine(await activityAs(ADMISSIONS.id, yesterday), [`${year}:first`])).toEqual([])
    const leadsOnly = await createThrowawayStaff(["leads.view"])
    expect(mine(await activityAs(leadsOnly.id), [`${year}:first`])).toEqual([])
    // A year with nobody in it has no one to ask.
    const empty = await feeYear(today)
    expect(mine(await activityAs(MANAGER.id), [`${empty}:first`])).toEqual([])
  })
})

describe("#431 Remind the manager", () => {
  test("an Officer reminds once a day about a pending Staff child or Qualified orphan request, and the Manager reads who", async () => {
    const requestId = await discount(await walkIn(), "qualified_orphan")
    const admissions = await signedIn(ADMISSIONS)
    const first = await admissions.rpc("remind_discount_manager", { request_id: requestId })
    expect(first.error).toBeNull()
    expect(first.data).toMatchObject({ reminded_by: ADMISSIONS.name })
    const again = await (await signedIn(MANAGER)).rpc("remind_discount_manager", { request_id: requestId })
    expect(again.error?.message).toBe("already_reminded")
    expect(mine(await activityAs(MANAGER.id), [requestId])).toMatchObject([{ reminded_by: ADMISSIONS.name, reminded_at: expect.any(String) }])
  })

  test("refuses a Sibling request, a decided one, an unknown one, staff without leads.edit, and anon", async () => {
    const admissions = await signedIn(ADMISSIONS)
    const sibling = await siblingRequest(await walkIn())
    expect((await admissions.rpc("remind_discount_manager", { request_id: sibling })).error?.message).toBe("wrong_kind")
    const decided = await discount(await walkIn(), "staff_child")
    expect((await decideDiscount(await signedIn(MANAGER), decided, { decision: "grant" })).ok).toBe(true)
    expect((await admissions.rpc("remind_discount_manager", { request_id: decided })).error?.message).toBe("decided")
    expect((await admissions.rpc("remind_discount_manager", { request_id: randomUUID() })).error?.message).toBe("not_found")

    const pending = await discount(await walkIn(), "staff_child")
    expect((await (await signedIn(ACCOUNTANT)).rpc("remind_discount_manager", { request_id: pending })).error?.message).toBe("forbidden")
    const editOnly = await createThrowawayStaff(["leads.edit"])
    expect((await (await signedIn(editOnly)).rpc("remind_discount_manager", { request_id: pending })).error?.message).toBe("forbidden")
    expect((await anonClient().rpc("remind_discount_manager", { request_id: pending })).error?.code).toBe("42501")
    expect(mine(await activityAs(MANAGER.id), [pending])).toMatchObject([{ reminded_at: null }])
  })
})

describe("#432 Ask the parents for proof", () => {
  test("the draft names the family and the number on file; each ask is recorded and the latest shows", async () => {
    const lead = await walkIn()
    const sibling = await walkIn()
    const requestId = await siblingRequest(lead, sibling)

    const admissions = await signedIn(ADMISSIONS)
    const draft = await admissions.rpc("sibling_proof_draft", { request_id: requestId })
    expect(draft.error).toBeNull()
    expect(draft.data).toMatchObject({
      lead_id: lead,
      student_name: await childName(lead),
      sibling_name: await childName(sibling),
      parent_name: expect.stringContaining("Walk Parent"),
      relationship: "Father",
      channel: expect.stringMatching(/^(whatsapp|sms)$/),
      sms_phone: expect.any(String),
    })

    const asked = await admissions.rpc("record_sibling_proof_ask", { request_id: requestId, channel: "sms", template_id: "sms_sibling_proof_v1" })
    expect(asked.error).toBeNull()
    expect(asked.data).toMatchObject({ asked_by: ADMISSIONS.name })
    // The Manager may ask too, and ask again.
    const byManager = await (await signedIn(MANAGER)).rpc("record_sibling_proof_ask", {
      request_id: requestId,
      channel: "whatsapp",
      template_id: "whatsapp_sibling_proof_v1",
    })
    expect(byManager.error).toBeNull()
    expect(mine(await activityAs(ADMISSIONS.id), [requestId])).toMatchObject([{ asked_by: MANAGER.name, sibling_name: await childName(sibling) }])
    const count = await asSystem(async (sql) => (await sql.query("select 1 from public.sibling_proof_asks where request_id = $1", [requestId])).rowCount)
    expect(count).toBe(2)
  })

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
  test("a first payment recorded since announcing began waits for an Officer until announced, never for the Accountant", async () => {
    await announcingSinceTwoDaysAgo()
    const lead = await payableLead()
    const first = await pay(lead, 400_000)
    const later = await pay(lead, 200_000)
    await recordedAt(first, new Date(dayStart.getTime() - 1000))

    const before = await activityAs(ADMISSIONS.id)
    expect(mine(before, [first])).toMatchObject([{ kind: "fee_paid", waiting: true, first: true, announced_at: null }])
    expect(mine(before, [later])).toMatchObject([{ kind: "fee_paid", waiting: false, first: false }])
    expect(mine(await activityAs(ACCOUNTANT.id), [first])).toEqual([])

    const admissions = await signedIn(ADMISSIONS)
    expect((await admissions.rpc("record_fee_announcement", { payment_id: later, channel: "copy", template_id: "fee_announcement_v1" })).error?.message).toBe(
      "not_first",
    )
    const announced = await admissions.rpc("record_fee_announcement", { payment_id: first, channel: "whatsapp", template_id: "fee_announcement_v1" })
    expect(announced.error).toBeNull()
    expect(announced.data).toMatchObject({ announced_by: ADMISSIONS.name })
    expect(
      (await (await signedIn(MANAGER)).rpc("record_fee_announcement", { payment_id: first, channel: "copy", template_id: "fee_announcement_v1" })).error
        ?.message,
    ).toBe("already_announced")

    expect(mine(await activityAs(ADMISSIONS.id), [first])).toEqual([])
    expect(mine(await activityAs(ADMISSIONS.id, yesterday), [first])).toMatchObject([{ announced_by: ADMISSIONS.name }])
  })

  test("an earlier Fee waived row does not keep the first payment from waiting", async () => {
    await announcingSinceTwoDaysAgo()
    const lead = await payableLead()
    await asSystem((sql) =>
      sql.query(
        "insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by, recorded_at) values ($1, 'fee_waived', null, $2, $3, $4)",
        [lead, yesterday, ACCOUNTANT.id, new Date(dayStart.getTime() - 60_000)],
      ),
    )
    const first = await pay(lead, 400_000)
    await recordedAt(first, new Date(dayStart.getTime() - 1000))
    expect(mine(await activityAs(ADMISSIONS.id), [first])).toMatchObject([{ kind: "fee_paid", waiting: true, first: true }])
  })

  test("a payment from before announcing began never waits", async () => {
    await announcingSinceTwoDaysAgo()
    const lead = await payableLead()
    const old = await pay(lead, 400_000)
    const since = await asSystem(async (sql) => (await sql.query<{ since: Date }>("select since from public.fee_announcements_start")).rows[0].since)
    await recordedAt(old, new Date(since.getTime() - 1000))
    expect(mine(await activityAs(ADMISSIONS.id), [old])).toEqual([])
    // Families paid before then were welcomed by hand: no announcing it now.
    const refused = await (await signedIn(ADMISSIONS)).rpc("record_fee_announcement", { payment_id: old, channel: "copy", template_id: "fee_announcement_v1" })
    expect(refused.error?.message).toBe("before_announcing")
  })

  test("a returning student's first payment never waits and cannot be announced", async () => {
    await announcingSinceTwoDaysAgo()
    const lead = await payableLead()
    await asSystem(async (sql) => {
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.leads set current_student = true, moved_up_from_class = 'STD 1', imported_name_key = $2 where id = $1", [lead, randomUUID()])
    })
    const paymentId = await pay(lead, 400_000)
    await recordedAt(paymentId, new Date(dayStart.getTime() - 1000))
    expect(mine(await activityAs(ADMISSIONS.id), [paymentId])).toEqual([])
    expect(mine(await activityAs(ADMISSIONS.id, yesterday), [paymentId])).toMatchObject([{ first: true, current_student: true }])
    const refused = await (await signedIn(ADMISSIONS)).rpc("record_fee_announcement", { payment_id: paymentId, channel: "copy", template_id: "fee_announcement_v1" })
    expect(refused.error?.message).toBe("current_student")
  })

  test("a child stays announced when the announced payment is voided", async () => {
    await announcingSinceTwoDaysAgo()
    const lead = await payableLead()
    const first = await pay(lead, 400_000)
    const later = await pay(lead, 200_000)
    await recordedAt(first, new Date(dayStart.getTime() - 1000))
    const announced = await (await signedIn(ADMISSIONS)).rpc("record_fee_announcement", { payment_id: first, channel: "copy", template_id: "fee_announcement_v1" })
    expect(announced.error).toBeNull()
    const voided = await adjustPayment(await signedIn(ACCOUNTANT), first, { reason: "Duplicate entry", void: true, note: null }, randomUUID())
    expect(voided.ok).toBe(true)
    expect(mine(await activityAs(ADMISSIONS.id), [later])).toMatchObject([{ first: true, announced_by: ADMISSIONS.name }])
  })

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

describe("the records", () => {
  test("staff cannot write the three records, or when announcing began, directly", async () => {
    const manager = await signedIn(MANAGER)
    const requestId = await discount(await walkIn(), "staff_child")
    const writes = [
      manager.from("discount_reminders").insert({ request_id: requestId, reminded_by: MANAGER.id, reminded_on: today }),
      manager.from("sibling_proof_asks").insert({ request_id: requestId, channel: "sms", template_id: "sms_sibling_proof_v1", asked_by: MANAGER.id }),
      manager.from("fee_announcements_start").update({ since: new Date().toISOString() }).eq("only_row", true),
      manager.from("fee_announcements").delete().eq("announced_by", MANAGER.id),
    ]
    for (const write of writes) expect((await write).error?.code).toBe("42501")
  })

  test("the internal helpers cannot be called", async () => {
    const manager = await signedIn(MANAGER)
    expect((await manager.rpc("first_school_fee_payment", { lead_id: randomUUID() })).error).not.toBeNull()
    expect((await manager.rpc("instalment_due_counts", { schedule_year: thisYear, instalment: "first" })).error).not.toBeNull()
  })
})

describe("pages", () => {
  test("pages never overlap, add up to the total, and put the day's rows before the waiting ones", async () => {
    const seen = await activityAs(MANAGER.id)
    expect(seen.rows).toHaveLength(seen.total)
    expect(new Set(seen.rows.map((row) => `${row.kind}:${row.id}`)).size).toBe(seen.total)
    const firstWaiting = seen.rows.findIndex((row) => row.waiting)
    expect(seen.rows.slice(firstWaiting === -1 ? seen.rows.length : firstWaiting).every((row) => row.waiting)).toBe(true)
    const day = seen.rows.slice(0, firstWaiting === -1 ? seen.rows.length : firstWaiting)
    const firstTimed = day.findIndex((row) => !row.all_day)
    expect(day.slice(firstTimed === -1 ? day.length : firstTimed).every((row) => !row.all_day)).toBe(true)
  })

  test("refuses an unreadable offset or limit", async () => {
    const manager = await signedIn(MANAGER)
    for (const [row_offset, row_limit, field] of [
      [-1, 10, "row_offset"],
      [0, 0, "row_limit"],
      [0, 101, "row_limit"],
    ] as const) {
      const { error } = await manager.rpc("home_activity", { day: today, row_offset, row_limit })
      expect(error?.message).toBe("invalid")
      expect(JSON.parse(error?.details ?? "{}")).toEqual({ field })
    }
  })

  test("an offset at the top of the integer range gives an empty page with the total", async () => {
    const { data, error } = await (await signedIn(MANAGER)).rpc("home_activity", { day: today, row_offset: 2_147_483_647, row_limit: 100 })
    expect(error).toBeNull()
    expect(data).toMatchObject({ rows: [] })
    expect((data as { total: number }).total).toBeGreaterThanOrEqual(0)
  })

  test("the service reads one page of ten with the total, for today and an earlier day", async () => {
    for (const day of [today, yesterday]) {
      const page = await getHomeActivity(await signedIn(MANAGER), day, 1)
      if (!page.ok) throw new Error(page.error)
      expect(page.data.rows.length).toBeLessThanOrEqual(10)
      expect(page.data.pageCount).toBe(Math.max(1, Math.ceil(page.data.total / 10)))
    }
  })
})
