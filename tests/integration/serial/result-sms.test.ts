import { randomInt, randomUUID } from "node:crypto"

import { afterEach, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadHistory } from "@/lib/services/audit"
import { recordInterviewResult, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import { getLatestResultRelease, listReleaseStatus } from "@/lib/services/result-release"
import { getResultSmsBudget, sendResultSms } from "@/lib/services/result-sms"
import type { SmsSender } from "@/lib/services/sms"

import { anonClient, asSystem, secretClient, signedIn } from "../../support/db"
import { ACCOUNTANT, ADMISSIONS, SUPER_ADMIN } from "../../support/fixtures"

// Interview results by SMS through Beem (decision 3 A) against local
// Supabase: reserve_result_sms checks the release gate, the values the
// message was built from and the day's budget; record_sms records the
// release only once Beem took the SMS, by the staff member who sent it.
// Serial: some tests change the SMS settings, which the whole database shares.

const OFFICE = "+255 673 526 644"
const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

const mobile = () => `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
const landline = () => `022${String(randomInt(0, 10_000_000)).padStart(7, "0")}`

async function interviewedLead({ phone = mobile(), paid = true }: { phone?: string; paid?: boolean } = {}) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "RESULT SMS PARENT", relationship: "Mother", phone } },
    student: {
      fullName: `CANDIDATE ${randomUUID().replace(/[^a-z]/g, "").slice(0, 6).toUpperCase()}`,
      className: "STD 4",
      enrollmentYear: thisYear + 1,
      dayOrBoarding: "Day",
    },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const leadId = created.data.leadId
  const registered = await registerForInterview(await signedIn(ADMISSIONS), leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const interviewId = registered.data.interviewId
  const recorded = await recordInterviewResult(await signedIn(ADMISSIONS), interviewId, { interviewDate: today, result: "Passed", score: 81 })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  if (paid) {
    const marked = await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")
    if (!marked.ok) throw new Error(`fee failed: ${marked.error}`)
  }
  return { leadId, interviewId }
}

function keptSender(answer: Awaited<ReturnType<SmsSender>> = { ok: true, data: { requestId: "kept" } }) {
  const messages: { to: string; message: string }[] = []
  const send: SmsSender = async (to, message) => {
    messages.push({ to, message })
    return answer
  }
  return { send, messages }
}

async function send(
  lead: { leadId: string; interviewId: string },
  sender: SmsSender,
  { seenReleases = 0 as number | null, as = ADMISSIONS } = {},
) {
  return sendResultSms(await signedIn(as), secretClient(), sender, {
    leadId: lead.leadId,
    interviewId: lead.interviewId,
    seenReleases,
    shown: { result: "Passed", score: 81 },
    officePhone: OFFICE,
  })
}

async function resultSends(interviewId: string) {
  return asSystem(async (sql) =>
    (
      await sql.query<{ result: string; parts: number; staff_id: string; carried: Record<string, unknown> }>(
        "select result, parts, staff_id, carried from public.sms_sends where interview_id = $1 order by created_at",
        [interviewId],
      )
    ).rows,
  )
}

async function historyOf(leadId: string, action: string) {
  const history = await getLeadHistory(await signedIn(SUPER_ADMIN), leadId)
  if (!history.ok) throw new Error(history.error)
  return history.data.entries.filter((e) => e.action === action)
}

let restoreBudget: number | null = null

afterEach(async () => {
  if (restoreBudget === null) return
  const back = restoreBudget
  restoreBudget = null
  await asSystem((sql) => sql.query("update public.sms_settings set daily_budget = $1", [back]))
})

describe("sending a result by SMS through Beem", () => {
  test("sends it, and records the release by the staff member who sent it, through Beem", async () => {
    const lead = await interviewedLead()
    const { send: sender, messages } = keptSender()

    const answer = await send(lead, sender)
    expect(answer).toMatchObject({ ok: true, data: { phone: expect.stringMatching(/^\+2556\d{8}$/) } })
    expect(messages).toHaveLength(1)
    expect(messages[0].message).toContain("amefaulu usaili wa Al-Rahmah Schools kwa alama 81%")

    const [row] = await resultSends(lead.interviewId)
    expect(row).toMatchObject({
      result: "sent",
      parts: 2,
      staff_id: expect.any(String),
      carried: { lead_id: lead.leadId, result: "Passed", score: 81, template_id: "sms_passed_v1" },
    })

    const [release] = await historyOf(lead.leadId, "result_released")
    expect(release).toMatchObject({ actor: ADMISSIONS.name, record: null })
    expect(Object.fromEntries(release.changes.map((c) => [c.field, c.to]))).toMatchObject({
      interview_id: lead.interviewId,
      channel: "sms",
      number_used: "direct",
      result: "Passed",
      score: 81,
      template_id: "sms_passed_v1",
      sent_through: "beem",
    })

    const latest = await getLatestResultRelease(await signedIn(ADMISSIONS), lead.interviewId)
    expect(latest).toMatchObject({ ok: true, data: { count: 1, latest: { channel: "sms", releasedBy: ADMISSIONS.name } } })
    const status = await listReleaseStatus(await signedIn(ADMISSIONS), [lead.interviewId])
    expect(status.ok && status.data.get(lead.interviewId)?.readyToSend).toBe(false)
  })

  test("a send Beem didn't take records no release, says so in the history, and can be tried again", async () => {
    const lead = await interviewedLead()

    expect(await send(lead, keptSender({ ok: false, error: "beem_timeout" }).send)).toEqual({ ok: false, error: { code: "not_sent" } })
    expect(await historyOf(lead.leadId, "result_released")).toEqual([])
    const [failed] = await historyOf(lead.leadId, "result_sms_failed")
    expect(failed).toMatchObject({ actor: ADMISSIONS.name, record: null })
    expect(Object.fromEntries(failed.changes.map((c) => [c.field, c.to]))).toMatchObject({
      interview_id: lead.interviewId,
      error_code: "beem_timeout",
    })

    expect(await send(lead, keptSender().send)).toMatchObject({ ok: true })
    expect(await historyOf(lead.leadId, "result_released")).toHaveLength(1)
  })

  test("a page that saw fewer releases than exist is refused, and sending many takes only a result ready to send", async () => {
    const lead = await interviewedLead()
    expect(await send(lead, keptSender().send, { seenReleases: null })).toMatchObject({ ok: true })

    const { send: sender, messages } = keptSender()
    expect(await send(lead, sender, { seenReleases: 0 })).toEqual({ ok: false, error: { code: "sent_meanwhile" } })
    expect(await send(lead, sender, { seenReleases: null })).toEqual({ ok: false, error: { code: "already_sent" } })
    expect(messages).toEqual([])
    // A page that saw the release may send it again.
    expect(await send(lead, sender, { seenReleases: 1 })).toMatchObject({ ok: true })
  })

  test("refuses a result or score other than the one the message was built from", async () => {
    const lead = await interviewedLead()
    const staff = await signedIn(ADMISSIONS)
    const { error } = await staff.rpc("reserve_result_sms", {
      interview_id: lead.interviewId,
      parts: 2,
      expected_result: "Passed",
      expected_score: 80,
    })
    expect(error?.message).toBe("changed")
    expect(await resultSends(lead.interviewId)).toEqual([])
  })

  test("refuses a phone other than the one the page showed", async () => {
    const lead = await interviewedLead()
    const staff = await signedIn(ADMISSIONS)
    const { error } = await staff.rpc("reserve_result_sms", {
      interview_id: lead.interviewId,
      parts: 2,
      expected_result: "Passed",
      expected_score: 81,
      seen_releases: 0,
      expected_phone: "+255799999999",
    })
    expect(error?.message).toBe("phone_changed")
    expect(await resultSends(lead.interviewId)).toEqual([])
  })

  test("refuses an unpaid fee, a phone that isn't a Tanzanian mobile, and a send already under way", async () => {
    const unpaid = await interviewedLead({ paid: false })
    expect(await send(unpaid, keptSender().send)).toEqual({ ok: false, error: { code: "not_paid" } })

    const landlineLead = await interviewedLead({ phone: landline() })
    const staff = await signedIn(ADMISSIONS)
    const landlineTry = await staff.rpc("reserve_result_sms", {
      interview_id: landlineLead.interviewId,
      parts: 2,
      expected_result: "Passed",
      expected_score: 81,
    })
    expect(landlineTry.error?.message).toBe("no_sms_number")

    const lead = await interviewedLead()
    const reserve = () =>
      staff.rpc("reserve_result_sms", { interview_id: lead.interviewId, parts: 2, expected_result: "Passed", expected_score: 81 })
    expect((await reserve()).data).toMatchObject({ outcome: "reserved" })
    expect((await reserve()).error?.message).toBe("sending_now")

    // One whose answer was never recorded stops holding the interview after
    // 5 minutes, and stays counted in the day.
    await asSystem((sql) =>
      sql.query("update public.sms_sends set created_at = created_at - interval '6 minutes' where interview_id = $1", [lead.interviewId]),
    )
    expect((await reserve()).data).toMatchObject({ outcome: "reserved" })
    expect((await resultSends(lead.interviewId)).map((r) => r.result)).toEqual(["provider_error", "reserved"])
  })

  test("once the day's SMS are used up, sends nothing and records the refusal in the log", async () => {
    const lead = await interviewedLead()
    const spent = await asSystem(async (sql) => {
      const { rows } = await sql.query<{ daily_budget: number; spent: number }>(
        `select daily_budget,
                (select coalesce(sum(parts), 0)::int from public.sms_sends
                 where tz_day = (now() at time zone 'Africa/Dar_es_Salaam')::date
                   and result in ('reserved', 'sent', 'provider_error')) as spent
         from public.sms_settings`,
      )
      restoreBudget = rows[0].daily_budget
      return rows[0].spent
    })
    await asSystem((sql) => sql.query("update public.sms_settings set daily_budget = $1", [spent + 1]))

    const { send: sender, messages } = keptSender()
    expect(await send(lead, sender)).toEqual({ ok: false, error: { code: "budget_reached", dailyBudget: spent + 1 } })
    expect(messages).toEqual([])
    expect((await resultSends(lead.interviewId)).map((r) => r.result)).toEqual(["budget_reached"])
    expect(await historyOf(lead.leadId, "result_released")).toEqual([])
  })

  test("only staff who may send results can reserve one", async () => {
    const lead = await interviewedLead()
    const args = { interview_id: lead.interviewId, parts: 2, expected_result: "Passed", expected_score: 81 }
    expect((await (await signedIn(ACCOUNTANT)).rpc("reserve_result_sms", args)).error?.message).toBe("forbidden")
    expect((await anonClient().rpc("reserve_result_sms", args)).error?.code).toBe("42501")
    expect(await resultSends(lead.interviewId)).toEqual([])
  })

  test("the day's budget, and what is left of it, go only to staff who may send results", async () => {
    const before = await getResultSmsBudget(await signedIn(ADMISSIONS))
    if (!before.ok) throw new Error(before.error)
    expect(before.data.leftToday).toBeLessThanOrEqual(before.data.dailyBudget)

    // One result sent takes its parts off what is left today.
    const lead = await interviewedLead()
    expect((await send(lead, keptSender().send)).ok).toBe(true)
    const [sent] = await resultSends(lead.interviewId)
    const after = await getResultSmsBudget(await signedIn(ADMISSIONS))
    expect(after).toEqual({ ok: true, data: { dailyBudget: before.data.dailyBudget, leftToday: Math.max(before.data.leftToday - sent.parts, 0) } })

    expect(await getResultSmsBudget(await signedIn(ACCOUNTANT))).toEqual({ ok: false, error: "forbidden" })
    expect((await anonClient().rpc("result_sms_budget")).error?.code).toBe("42501")
  })
})
