import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { checkPromoCodeAvailable, createPromoCode, getPromoCodeImpact, listPromoCodes, setPromoCodeState, updatePromoCode } from "@/lib/services/promo-codes"
import { findDiscountCode, getLeadReferral, setLeadReferralCode } from "@/lib/services/referral"
import { exportStudents } from "@/lib/services/student-export"

import { agentWithLogin } from "../support/agent-students"
import { anonClient, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { actAs, discountPhone, expectedFee, freshAgentCode, freshCode, leadWithCode, lockedAmount, payInterview } from "../support/discount-codes"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Promo codes (owner decisions of 2026-11-09): school codes with a name and
// an amount, never tied to an agent. One namespace with agent codes. Active
// gives the discount, Paused nothing until resumed, Ended is final, and an
// Active code past its last day is Expired. A Paid fee never moves.

async function newPromo(amount = 25000, code = freshCode("P")) {
  const made = await createPromoCode(await signedIn(MANAGER), { name: `Instagram ${code}`, code, amount, endsOn: null, note: null })
  if (!made.ok) throw new Error(`could not create ${code}: ${made.error}`)
  return made.data
}

describe("who may manage Promo codes", () => {
  test("staff without discount_codes.manage are refused every write and impact, and a signed-out visitor every call", async () => {
    const promo = await newPromo()
    const calls = [
      ["create_promo_code", { name: "Nope", code: freshCode("N"), amount: 1000, ends_on: null, note: null }],
      ["update_promo_code", { id: promo.id, name: "Nope", amount: 1000, ends_on: null, note: null, reason: "x" }],
      ["set_promo_code_state", { id: promo.id, state: "paused", reason: "x" }],
      ["promo_code_fee_impact", { id: promo.id, amount: 1000, state: null, ends_on: null, ends_on_given: false }],
    ] as const
    for (const client of [await signedIn(ADMISSIONS), await signedIn(await createThrowawayStaff(["leads.view"]))]) {
      for (const [fn, args] of calls) {
        const { error } = await client.rpc(fn, args)
        expect(error?.message, fn).toBe("not_permitted")
      }
    }
    for (const [fn, args] of [...calls, ["list_promo_codes", {}], ["find_discount_code", { typed_code: promo.code }]] as const) {
      const { error } = await anonClient().rpc(fn, args)
      expect(error?.code, fn).toBe("42501")
    }
    // Every role holds leads.view (#622), so every staff member reads it.
  })
})

describe("one code namespace", () => {
  // A code and its twin across the box's hyphen are one code: ABC123 is
  // ABC-123 (#462).
  test("a Promo code may not take an agent's code or its twin, current or retired", async () => {
    const code = freshAgentCode("A")
    const manager = await signedIn(MANAGER)
    const agent = await manager.rpc("create_marketing_agent", {
      full_name: `Juma Namespace ${randomUUID().slice(0, 6)}`,
      phone: discountPhone(),
      whatsapp: "",
      email: "",
      code,
    })
    expect((agent.data as { outcome: string }).outcome).toBe("created")
    expect(await createPromoCode(manager, { name: "Clash", code, amount: 5000, endsOn: null, note: null })).toEqual({ ok: false, error: "code-taken" })
    expect(await checkPromoCodeAvailable(manager, code)).toEqual({ ok: true, data: { kind: "agent", code } })
    const twin = code.replace("-", "")
    expect(await createPromoCode(manager, { name: "Clash", code: twin, amount: 5000, endsOn: null, note: null })).toEqual({ ok: false, error: "code-taken" })
    expect(await checkPromoCodeAvailable(manager, twin)).toEqual({ ok: true, data: { kind: "agent", code: twin } })

    const retiredCode = freshAgentCode("R")
    const retiring = await manager.rpc("create_marketing_agent", {
      full_name: `Retiring Namespace ${randomUUID().slice(0, 6)}`,
      phone: discountPhone(),
      whatsapp: "",
      email: "",
      code: retiredCode,
    })
    const retiringId = (retiring.data as { agent: { id: string } }).agent.id
    expect((await manager.rpc("change_marketing_agent_status", { agent_id: retiringId, kind: "retired", reason: "Left" })).error).toBeNull()
    expect(await createPromoCode(manager, { name: "Retired clash", code: retiredCode.replace("-", ""), amount: 5000, endsOn: null, note: null })).toEqual({
      ok: false,
      error: "code-taken",
    })
  })

  test("an agent may not take a Promo code's twin, through create, check and the agent import", async () => {
    const agentCode = freshAgentCode("Y")
    const promo = await newPromo(25000, agentCode.replace("-", ""))
    const manager = await signedIn(MANAGER)
    const draft = { full_name: `Asha Namespace ${randomUUID().slice(0, 6)}`, phone: discountPhone(), whatsapp: "", email: "", code: agentCode }
    const created = await manager.rpc("create_marketing_agent", draft)
    expect(created.error?.message).toBe("code_taken")
    const checked = await manager.rpc("check_marketing_agent", draft)
    expect(checked.error?.message).toBe("code_taken")
    const imported = await manager.rpc("check_agent_import", {
      rows: [{ sheet_row: 2, code: agentCode, full_name: draft.full_name, phone: draft.phone, whatsapp: null, email: null }],
    })
    expect(imported.data).toEqual([{ sheet_row: 2, verdict: { verdict: "promo_code" } }])
    // The trigger holds even for the database owner.
    const direct = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      return sql
        .query("insert into public.marketing_agents (full_name, phone, code) values ('Direct Clash', $1, $2)", [discountPhone(), agentCode])
        .then(() => "inserted", (error: Error) => error.message)
    })
    expect(direct).toBe("code_taken")
    expect(await checkPromoCodeAvailable(manager, promo.code)).toEqual({
      ok: true,
      data: { kind: "promo-code", code: promo.code, name: expect.any(String) },
    })
    expect(await checkPromoCodeAvailable(manager, freshCode("F"))).toMatchObject({ ok: true, data: { kind: "available" } })
    expect(await checkPromoCodeAvailable(manager, "kodi€")).toEqual({ ok: true, data: { kind: "invalid" } })
    expect(await checkPromoCodeAvailable(manager, "ABC--1")).toEqual({ ok: true, data: { kind: "invalid" } })
  })
})

describe("a lead carrying a Promo code", () => {
  test("pays the full fee less the code's amount while Active, and nothing off while Paused or Ended; a Paid fee never moves", async () => {
    const promo = await newPromo(25000)
    const unpaid = await leadWithCode(null)
    const paid = await leadWithCode(null)
    const admissions = await signedIn(ADMISSIONS)
    expect(await setLeadReferralCode(admissions, unpaid, promo.code.toLowerCase())).toEqual({ ok: true, data: { code: promo.code } })
    expect(await setLeadReferralCode(admissions, paid, promo.code)).toEqual({ ok: true, data: { code: promo.code } })
    expect(await payInterview(paid)).toBe(25000)

    const referral = await getLeadReferral(admissions, unpaid)
    expect(referral).toEqual({
      ok: true,
      data: expect.objectContaining({
        code: promo.code,
        kind: "promo",
        holderName: `Instagram ${promo.code}`,
        discountState: "active",
        state: "approved",
        agentName: null,
        amount: 25000,
        amountOff: 25000,
        discountApplied: true,
        promoCodeId: promo.id,
      }),
    })
    expect((await secretClient().rpc("discount_code_estimate", { code: promo.code }).single()).data).toEqual({ state: "approved", amount: 25000 })

    const manager = await signedIn(MANAGER)
    expect(await getPromoCodeImpact(manager, promo.id, { state: "paused" })).toEqual({
      ok: true,
      data: [expect.objectContaining({ leadId: unpaid, feeNow: 25000, feeAfter: 50000 })],
    })
    expect(await setPromoCodeState(manager, promo.id, "paused", "Campaign on hold")).toEqual({ ok: true, data: { feeChangeCount: 1 } })
    expect(await inRolledBackTransaction((sql) => expectedFee(sql, unpaid))).toBe(50000)
    expect((await secretClient().rpc("discount_code_estimate", { code: promo.code }).single()).data).toEqual({ state: "switched_off", amount: 50000 })
    expect(await setPromoCodeState(manager, promo.id, "paused", "Again")).toEqual({ ok: false, error: "no-change" })

    expect(await setPromoCodeState(manager, promo.id, "active", "Back on")).toEqual({ ok: true, data: { feeChangeCount: 1 } })
    expect(await updatePromoCode(manager, promo.id, { name: `Instagram ${promo.code}`, amount: 30000, endsOn: null, note: null, reason: "Bigger push" })).toEqual({
      ok: true,
      data: { feeChangeCount: 1 },
    })
    expect(await inRolledBackTransaction((sql) => expectedFee(sql, unpaid))).toBe(20000)

    expect(await setPromoCodeState(manager, promo.id, "ended", "Campaign over")).toEqual({ ok: true, data: { feeChangeCount: 1 } })
    expect(await inRolledBackTransaction((sql) => expectedFee(sql, unpaid))).toBe(50000)
    // The Paid fee keeps the amount the family paid through every change.
    expect(await lockedAmount(paid)).toBe(25000)

    // Ended is final, and the lead keeps the code in its history.
    expect(await setPromoCodeState(manager, promo.id, "active", "Undo")).toEqual({ ok: false, error: "ended" })
    expect(await updatePromoCode(manager, promo.id, { name: "Renamed", amount: 30000, endsOn: null, note: null, reason: null })).toEqual({
      ok: false,
      error: "ended",
    })
    expect(await getLeadReferral(admissions, unpaid)).toMatchObject({
      ok: true,
      data: { code: promo.code, kind: "promo", discountState: "ended", state: "switched_off", amountOff: 0 },
    })
    // A lead may still be given an Ended code: the amount follows the state.
    const later = await leadWithCode(null)
    expect(await setLeadReferralCode(admissions, later, promo.code)).toEqual({ ok: true, data: { code: promo.code } })

    const list = await listPromoCodes(admissions)
    expect(list.ok && list.data.find((p) => p.id === promo.id)).toMatchObject({ state: "ended", studentCount: 3, unpaidCount: 2 })
  })

  test("an Active code past its last day reads as Expired and takes nothing off", async () => {
    const promo = await newPromo(20000)
    const lead = await leadWithCode(promo.code)
    const answer = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.promo_codes set ends_on = current_date - 3 where id = $1", [promo.id])
      const state = await sql.query<{ effective: string }>("select public.effective_state(p) as effective from public.promo_codes p where id = $1", [
        promo.id,
      ])
      return { state: state.rows[0].effective, fee: await expectedFee(sql, lead) }
    })
    expect(answer).toEqual({ state: "expired", fee: 50000 })
  })

  test("on its last day a code still takes its amount off, so a pause preview lists the fee it would raise", async () => {
    const promo = await newPromo(20000)
    const lead = await leadWithCode(promo.code)
    // Today in Tanzania, read inside one transaction, so the hour and time
    // zone the test runs at can't move the day.
    const lastDay = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.promo_codes set ends_on = public.tanzania_today() where id = $1", [promo.id])
      const state = await sql.query<{ effective: string }>("select public.effective_state(p) as effective from public.promo_codes p where id = $1", [
        promo.id,
      ])
      await actAs(sql, MANAGER.id)
      const { rows } = await sql.query<{ impact: { lead_id: string; fee_now: number; fee_after: number }[] }>(
        "select public.promo_code_fee_impact($1, null, 'paused', null, false) as impact",
        [promo.id],
      )
      return {
        state: state.rows[0].effective,
        fee: await expectedFee(sql, lead),
        pausing: rows[0].impact.map((row) => [row.lead_id, row.fee_now, row.fee_after]),
      }
    })
    expect(lastDay).toEqual({ state: "active", fee: 30000, pausing: [[lead, 30000, 50000]] })
  })

  test("the code never changes, Ended never comes back, and no Promo code is deleted, whoever writes", async () => {
    const promo = await newPromo()
    const outcome = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const attempt = async (query: string) => {
        await sql.query("savepoint s")
        const answer = await sql.query(query, [promo.id]).then(() => "done", (error: Error) => error.message)
        await sql.query("rollback to savepoint s")
        return answer
      }
      const code = await attempt("update public.promo_codes set code = 'CHANGED1' where id = $1")
      const remove = await attempt("delete from public.promo_codes where id = $1")
      await sql.query("update public.promo_codes set state = 'ended' where id = $1", [promo.id])
      const back = await attempt("update public.promo_codes set state = 'active' where id = $1")
      return { code, remove, back }
    })
    expect(outcome).toEqual({ code: "promo_code_locked", remove: "delete_refused", back: "promo_code_ended" })
  })
})

// Owner, 2026-11-17: a code typed before it was announced gives nothing. An
// imported record is a family's record, not a new application, and keeps
// the code whenever it was imported.
describe("only applications sent after the code was created get its discount (#471)", () => {
  async function promoHistory(id: string) {
    return inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ kind: string; student_count: number; lead_ids: string[] }>(
        "select kind, student_count, lead_ids from public.discount_amount_changes where promo_code_id = $1 order by sequence",
        [id],
      )
      return rows
    })
  }

  async function exportedFee(leadId: string): Promise<string> {
    const admissionNumber = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ admission_number: string }>("select admission_number from public.leads where id = $1", [leadId])
      return rows[0].admission_number
    })
    const result = await exportStudents(await signedIn(SUPER_ADMIN), { query: admissionNumber }, ["admission_number", "interview_fee_amount"])
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    return result.data.rows[0][1]
  }

  test("an application that carried the code before then never gets it, now or on any later read", async () => {
    const code = freshCode("E")
    const early = await leadWithCode(code)
    const earlyWithout = await leadWithCode(null)
    const promo = await newPromo(25000, code)
    // Creating the code moved no fee.
    expect(await promoHistory(promo.id)).toEqual([{ kind: "promo_created", student_count: 0, lead_ids: [] }])

    const admissions = await signedIn(ADMISSIONS)
    expect(await getLeadReferral(admissions, early)).toEqual({
      ok: true,
      data: expect.objectContaining({
        code,
        kind: "promo",
        discountState: "active",
        amount: 50000,
        amountOff: 0,
        discountApplied: false,
        sentBeforeCode: true,
        promoCodeId: promo.id,
      }),
    })
    // Staff putting the code on an application sent before it existed gives nothing either.
    expect(await setLeadReferralCode(admissions, earlyWithout, code)).toEqual({ ok: true, data: { code } })
    expect(await inRolledBackTransaction((sql) => expectedFee(sql, earlyWithout))).toBe(50000)

    // An application sent after it gets it.
    const later = await leadWithCode(code)
    expect(await getLeadReferral(admissions, later)).toMatchObject({ ok: true, data: { amount: 25000, amountOff: 25000, sentBeforeCode: false } })

    // The Referral code editor's lookup states the same for each application.
    expect(await findDiscountCode(admissions, code.toLowerCase(), { leadId: early })).toEqual({
      ok: true,
      data: expect.objectContaining({ kind: "promo", code, state: "active", amountOff: 0, sentBeforeCode: true }),
    })
    expect(await findDiscountCode(admissions, code, { leadId: later })).toEqual({
      ok: true,
      data: expect.objectContaining({ kind: "promo", code, amountOff: 25000, sentBeforeCode: false }),
    })
    // A role that sees no school learns nothing about the application.
    expect(await findDiscountCode(await signedIn(await createThrowawayStaff([], { noSchool: true })), code, { leadId: early })).toMatchObject({ ok: false, error: "no_access" })

    // Every change counts and lists only the later application.
    const manager = await signedIn(MANAGER)
    expect(await getPromoCodeImpact(manager, promo.id, { state: "paused" })).toEqual({
      ok: true,
      data: [expect.objectContaining({ leadId: later, feeNow: 25000, feeAfter: 50000 })],
    })
    expect(await setPromoCodeState(manager, promo.id, "paused", "On hold")).toEqual({ ok: true, data: { feeChangeCount: 1 } })
    expect(await setPromoCodeState(manager, promo.id, "active", "Back on")).toEqual({ ok: true, data: { feeChangeCount: 1 } })
    expect(await updatePromoCode(manager, promo.id, { name: `Instagram ${code}`, amount: 30000, endsOn: null, note: null, reason: "Bigger" })).toEqual({
      ok: true,
      data: { feeChangeCount: 1 },
    })
    expect(await inRolledBackTransaction((sql) => expectedFee(sql, early))).toBe(50000)
    expect(await inRolledBackTransaction((sql) => expectedFee(sql, later))).toBe(20000)

    // The export states the same fees, and the early payment locks the full fee.
    const interviews: string[] = []
    for (const leadId of [early, later]) {
      const registered = await admissions.rpc("register_for_interview", { lead_id: leadId })
      expect(registered.error).toBeNull()
      interviews.push((registered.data as { interview_id: string }).interview_id)
    }
    expect(await exportedFee(early)).toBe("50000")
    expect(await exportedFee(later)).toBe("20000")
    const paid = await (await signedIn(ACCOUNTANT)).rpc("set_interview_fee_status", { interview_id: interviews[0], fee_status: "Paid" })
    expect(paid.data).toMatchObject({ locked_amount: 50000, discount_applied: false })

    // The list still counts every student carrying the code.
    const list = await listPromoCodes(admissions)
    expect(list.ok && list.data.find((p) => p.id === promo.id)).toMatchObject({ studentCount: 3 })
  })
})

describe("the agent portal", () => {
  test("never lists a lead carrying a Promo code", async () => {
    const agent = await agentWithLogin()
    const promo = await newPromo()
    const own = await leadWithCode(agent.code, `Portal Own ${randomInt(1000, 9999)}`)
    const promoLead = await leadWithCode(promo.code, `Portal Promo ${randomInt(1000, 9999)}`)
    const client = await signedIn(agent)
    const { data, error } = await client.rpc("agent_students", { search: null, page_limit: 100, page_offset: 0 })
    expect(error).toBeNull()
    const text = JSON.stringify(data)
    expect(text).not.toContain(promoLead)
    expect(text).not.toContain("Portal Promo")
    expect(own).toBeTruthy()
  })
})
