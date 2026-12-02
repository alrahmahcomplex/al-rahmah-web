import { randomInt, randomUUID } from "node:crypto"

import { afterEach, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import type { AdmissionForm } from "@/lib/admission-form"
import { admissionYears } from "@/lib/admission-form"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { admissionSmsText, sendAdmissionSms } from "@/lib/services/admission-sms"
import { getLeadHistory } from "@/lib/services/audit"
import type { SmsSender } from "@/lib/services/sms"

import { asSystem, secretClient, signedIn } from "../../support/db"
import { SUPER_ADMIN } from "../../support/fixtures"

// The Admission form SMS (prototype KA76QVeYBjdbNQn6RD63t9) against local
// Supabase: one SMS per form, the day's budget counted in SMS parts, form SMS
// stopping at their own cap, at most 3 a day to one mobile, and the history
// entry on each student once it has gone. Serial: some tests change the SMS
// settings, which the whole database shares.

const [, nextYear] = admissionYears()

const mobile = () => `07${String(randomInt(10_000_000, 100_000_000))}`
const e164 = (local: string) => `+255${local.slice(1)}`

function form(phone: string, children = 1): AdmissionForm {
  return {
    submissionKey: randomUUID(),
    parent: { fullName: "MWANAISHA SMS FIXTURE", relationship: "Mother", phone },
    children: Array.from({ length: children }, () => ({
      fullName: `PUPIL SMS ${randomUUID().replace(/[^a-z]/g, "").slice(0, 6).toUpperCase()}`,
      className: "KG 2" as const,
      enrollmentYear: nextYear,
      dayOrBoarding: "Day" as const,
    })),
  }
}

async function sent(sentForm: AdmissionForm) {
  const saved = await submitAdmissionForm(secretClient(), sentForm)
  if (!saved.ok) throw new Error(`form not saved: ${JSON.stringify(saved.error)}`)
  return saved.data
}

function keptSender(answer: Awaited<ReturnType<SmsSender>> = { ok: true, data: { requestId: "kept" } }) {
  const messages: { to: string; message: string }[] = []
  const send: SmsSender = async (to, message) => {
    messages.push({ to, message })
    return answer
  }
  return { send, messages }
}

async function textForm(sentForm: AdmissionForm, children: Awaited<ReturnType<typeof sent>>, send: SmsSender) {
  return sendAdmissionSms(secretClient(), send, {
    submissionKey: sentForm.submissionKey,
    phone: sentForm.parent.phone,
    language: "sw",
    parentName: sentForm.parent.fullName,
    children,
  })
}

async function leadIdsOf(submissionKey: string): Promise<string[]> {
  return asSystem(async (sql) =>
    (
      await sql.query<{ id: string }>(
        `select (o.value ->> 'lead_id') as id
         from public.admission_submissions s, jsonb_each(s.outcomes) o
         where s.submission_key = $1 order by (o.key)::int`,
        [submissionKey],
      )
    ).rows.map((row) => row.id),
  )
}

async function formSends(submissionKey: string) {
  return asSystem(async (sql) =>
    (
      await sql.query("select result, parts, to_phone from public.sms_sends where submission_key = $1 order by created_at", [submissionKey])
    ).rows,
  )
}

async function smsHistory(leadId: string) {
  const history = await getLeadHistory(await signedIn(SUPER_ADMIN), leadId)
  if (!history.ok) throw new Error(history.error)
  return history.data.entries.filter((entry) => entry.action === "admission_sms_sent")
}

// Today's spend, in SMS parts, and the settings as they were.
async function settingsNow() {
  return asSystem(async (sql) => {
    const { rows } = await sql.query<{ daily_budget: number; form_daily_cap: number; spent: number }>(
      `select daily_budget, form_daily_cap,
              (select coalesce(sum(parts), 0)::int from public.sms_sends
               where tz_day = (now() at time zone 'Africa/Dar_es_Salaam')::date
                 and result in ('reserved', 'sent', 'provider_error')) as spent
       from public.sms_settings`,
    )
    return rows[0]
  })
}

let restore: { daily_budget: number; form_daily_cap: number } | null = null

async function setSettings(values: { daily_budget?: number; form_daily_cap?: number }) {
  const now = await settingsNow()
  restore ??= { daily_budget: now.daily_budget, form_daily_cap: now.form_daily_cap }
  await asSystem((sql) =>
    sql.query("update public.sms_settings set daily_budget = $1, form_daily_cap = $2", [
      values.daily_budget ?? now.daily_budget,
      values.form_daily_cap ?? now.form_daily_cap,
    ]),
  )
  return now
}

afterEach(async () => {
  if (!restore) return
  const back = restore
  restore = null
  await asSystem((sql) => sql.query("update public.sms_settings set daily_budget = $1, form_daily_cap = $2", [back.daily_budget, back.form_daily_cap]))
})

describe("the Admission form SMS", () => {
  test("goes once per form, as joined SMS for several students, and each student's history says so", async () => {
    const phone = mobile()
    const sentForm = form(phone, 3)
    const children = await sent(sentForm)
    const sms = keptSender()

    const first = await textForm(sentForm, children, sms.send)
    expect(first.ok).toBe(true)
    expect(sms.messages).toEqual([{ to: e164(phone).slice(1), message: admissionSmsText("sw", sentForm.parent.fullName, children) }])

    // The same form again (a double tap): nothing more goes.
    expect(await textForm(sentForm, children, sms.send)).toEqual({ ok: false, error: { kind: "duplicate" } })
    expect(sms.messages).toHaveLength(1)
    expect(await formSends(sentForm.submissionKey)).toEqual([{ result: "sent", parts: 2, to_phone: e164(phone) }])

    const leads = await leadIdsOf(sentForm.submissionKey)
    expect(leads).toHaveLength(3)
    for (const [index, leadId] of leads.entries()) {
      const entries = await smsHistory(leadId)
      expect(entries).toHaveLength(1)
      expect(entries[0].actor).toBe("Admission form")
      expect(entries[0].changes).toEqual(
        expect.arrayContaining([
          { field: "admission_number", from: null, to: children[index].admissionNumber },
          { field: "sent_to", from: null, to: e164(phone) },
        ]),
      )
    }
  })

  test("that didn't go writes no history and isn't sent again", async () => {
    const sentForm = form(mobile())
    const children = await sent(sentForm)
    const failing = keptSender({ ok: false, error: "timeout" })

    expect(await textForm(sentForm, children, failing.send)).toEqual({ ok: false, error: { kind: "provider-error", code: "timeout" } })
    expect(await textForm(sentForm, children, keptSender().send)).toEqual({ ok: false, error: { kind: "duplicate" } })
    expect(await formSends(sentForm.submissionKey)).toEqual([expect.objectContaining({ result: "provider_error" })])
    const [leadId] = await leadIdsOf(sentForm.submissionKey)
    expect(await smsHistory(leadId)).toEqual([])
  })

  test("goes to one mobile at most 3 times a day, without touching its confirmation numbers' limits", async () => {
    const phone = mobile()
    for (let i = 0; i < 3; i += 1) {
      const sentForm = form(phone)
      expect((await textForm(sentForm, await sent(sentForm), keptSender().send)).ok).toBe(true)
    }
    const fourth = form(phone)
    expect(await textForm(fourth, await sent(fourth), keptSender().send)).toEqual({ ok: false, error: { kind: "mobile-limited" } })

    const code = await secretClient().rpc("reserve_sms", { kind: "self_confirm", to_phone: e164(phone) })
    expect(code.data).toMatchObject({ outcome: "reserved" })
    await asSystem((sql) => sql.query("delete from public.sms_sends where to_phone = $1 and kind = 'self_confirm'", [e164(phone)]))
  })

  test("stop at their own daily cap, leaving the rest of the budget to the other SMS", async () => {
    await setSettings({ form_daily_cap: (await settingsNow()).spent })
    const sentForm = form(mobile())
    expect(await textForm(sentForm, await sent(sentForm), keptSender().send)).toEqual({ ok: false, error: { kind: "budget-reached" } })
    expect(await formSends(sentForm.submissionKey)).toEqual([expect.objectContaining({ result: "budget_reached" })])

    const other = e164(mobile())
    const courtesy = await secretClient().rpc("reserve_sms", { kind: "courtesy", to_phone: other })
    expect(courtesy.data).toMatchObject({ outcome: "reserved" })
    await asSystem((sql) => sql.query("delete from public.sms_sends where to_phone = $1", [other]))
  })

  test("count in SMS parts against the day's budget", async () => {
    const { spent } = await settingsNow()
    await setSettings({ daily_budget: spent + 1, form_daily_cap: spent + 10 })
    const twoParts = form(mobile(), 3)
    expect(await textForm(twoParts, await sent(twoParts), keptSender().send)).toEqual({ ok: false, error: { kind: "budget-reached" } })

    const onePart = form(mobile())
    expect((await textForm(onePart, await sent(onePart), keptSender().send)).ok).toBe(true)
    expect((await settingsNow()).spent).toBe(spent + 1)
  })

  test("are only reserved for a form that exists, and no other kind takes more than one part", async () => {
    const noForm = await secretClient().rpc("reserve_sms", {
      kind: "admission_form",
      to_phone: e164(mobile()),
      parts: 1,
      submission_key: randomUUID(),
    })
    expect(noForm.error?.message).toBe("invalid")

    const longCourtesy = await secretClient().rpc("reserve_sms", { kind: "courtesy", to_phone: e164(mobile()), parts: 2 })
    expect(longCourtesy.error?.message).toBe("invalid")

    const formWithoutKey = await secretClient().rpc("reserve_sms", { kind: "admission_form", to_phone: e164(mobile()) })
    expect(formWithoutKey.error?.message).toBe("invalid")
  })
})
