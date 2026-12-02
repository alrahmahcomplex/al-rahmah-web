import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

import { getHomeActivity } from "@/lib/services/home-activity"

function client(answer: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const rpc = vi.fn().mockResolvedValue({ data: answer.data ?? null, error: answer.error ?? null })
  return { supabase: { rpc } as unknown as SupabaseClient, rpc }
}

const DAY = "2026-11-15"
const at = "2026-11-15T06:00:00+00:00"
const lead = { lead_id: "l2", admission_number: "ADMSN-22222", student_name: "AMANI DAUDI PETRO", class_name: "KG 2" }
const mapped = { leadId: "l2", admissionNumber: "ADMSN-22222", studentName: "AMANI DAUDI PETRO", className: "KG 2" }
const custodian = { relationship: "Other", relationship_description: "Uncle" }
const custodianMapped = { relationship: "Other", relationshipDescription: "Uncle" }

describe("getHomeActivity", () => {
  it("asks for the day's page of ten and counts the pages", async () => {
    const { supabase, rpc } = client({ data: { total: 11, rows: [] } })
    expect(await getHomeActivity(supabase, DAY, 2)).toEqual({ ok: true, data: { rows: [], total: 11, page: 2, pageCount: 2 } })
    expect(rpc).toHaveBeenCalledWith("home_activity", { day: DAY, row_offset: 10, row_limit: 10 })
  })

  it("maps every kind's fields from the database's names, with waiting and who took each step", async () => {
    const rows = [
      { kind: "expected", id: "s1", at, waiting: false, sent_on: "2026-11-09", children: [lead] },
      { kind: "new_application", id: "l2", at, ...lead, referral_code: "AAN-132", status: "Visited", closure: null, called_by: "Rehema Mussa", called_at: at },
      { kind: "checked_in", id: "c1", at, ...lead, registered: true, checked_in_by: "Rehema Mussa" },
      { kind: "follow_up_logged", id: "u1", at, ...lead, ...custodian, method: "WhatsApp", comment: "Comes on Monday.", contacted_by: "Rehema Mussa" },
      { kind: "seat_call", id: "sc1", at, ...lead, call: "lost", outcome: "pays_by_date", promised_on: "2026-11-20", note: null, called_by: "Rehema Mussa" },
      { kind: "call_back", id: "f1", at, waiting: true, ...lead, ...custodian, due_on: "2026-11-06", note: null, custodian_name: "DAUDI PETRO AMANI" },
      { kind: "result_ready", id: "i1", at, ...lead, interview_date: "2026-11-14", result: "Passed", score: "78.5", changed_since_sent: true },
      { kind: "result_sent", id: "rs1", at, ...lead, ...custodian, result: "Passed", score: "78.5", channel: "sms", sent_by: "Rehema Mussa" },
      {
        kind: "discount_request",
        id: "r1",
        at,
        ...lead,
        discount: "sibling",
        note: "Birth certificates on Thursday.",
        requested_by: "Example Staff One",
        state: "refused",
        decided_by: "Example Manager",
        decided_at: at,
        sibling_name: "ALI DAUDI PETRO",
        reminded_by: null,
        reminded_at: null,
        asked_by: "Rehema Mussa",
        asked_at: at,
      },
      { kind: "discount_decided", id: "r1", at, ...lead, discount: "sibling", state: "refused", decided_by: "Example Manager", refusal_reason: "No proof." },
      { kind: "re_application", id: "x1", at, ...lead, asked_class: "FORM 1", differing_fields: ["class_name"], reviewed_by: null, reviewed_at: null },
      {
        kind: "fee_paid",
        id: "p1",
        at,
        ...lead,
        payment_type: "first_instalment",
        amount: 600000,
        recorded_by: "Example Accountant",
        first: true,
        open: true,
        gender: "Girl",
        seat: "KG 2 A",
        announced_by: null,
        announced_at: null,
      },
      { kind: "refund", id: "rf1", at, ...lead, amount: 300000, note: null, recorded_by: "Example Accountant" },
      { kind: "instalment_due", id: "2027:second", at, all_day: true, enrollment_year: 2027, instalment: "second", students: "40", owing: "12" },
    ]
    const { supabase } = client({ data: { total: rows.length, rows } })
    const result = await getHomeActivity(supabase, DAY, 1)
    const byMe = { by: "Rehema Mussa", at }
    expect(result.ok && result.data.rows).toEqual([
      { kind: "expected", id: "s1", at, waiting: false, sentOn: "2026-11-09", children: [mapped] },
      { kind: "new_application", id: "l2", at, waiting: false, ...mapped, referralCode: "AAN-132", status: "Visited", closure: null, called: byMe },
      { kind: "checked_in", id: "c1", at, waiting: false, ...mapped, registered: true, checkedInBy: "Rehema Mussa" },
      {
        kind: "follow_up_logged",
        id: "u1",
        at,
        waiting: false,
        ...mapped,
        ...custodianMapped,
        method: "WhatsApp",
        comment: "Comes on Monday.",
        contactedBy: "Rehema Mussa",
      },
      {
        kind: "seat_call",
        id: "sc1",
        at,
        waiting: false,
        ...mapped,
        call: "lost",
        outcome: "pays_by_date",
        promisedOn: "2026-11-20",
        note: null,
        calledBy: "Rehema Mussa",
      },
      {
        kind: "call_back",
        id: "f1",
        at,
        waiting: true,
        ...mapped,
        ...custodianMapped,
        dueOn: "2026-11-06",
        note: null,
        custodianName: "DAUDI PETRO AMANI",
        called: null,
      },
      { kind: "result_ready", id: "i1", at, waiting: false, ...mapped, interviewDate: "2026-11-14", result: "Passed", score: 78.5, changedSinceSent: true },
      { kind: "result_sent", id: "rs1", at, waiting: false, ...mapped, ...custodianMapped, result: "Passed", score: 78.5, channel: "sms", sentBy: "Rehema Mussa" },
      {
        kind: "discount_request",
        id: "r1",
        at,
        waiting: false,
        ...mapped,
        discount: "sibling",
        note: "Birth certificates on Thursday.",
        requestedBy: "Example Staff One",
        state: "refused",
        decided: { by: "Example Manager", at },
        siblingName: "ALI DAUDI PETRO",
        reminded: null,
        asked: byMe,
      },
      {
        kind: "discount_decided",
        id: "r1",
        at,
        waiting: false,
        ...mapped,
        discount: "sibling",
        state: "refused",
        decidedBy: "Example Manager",
        refusalReason: "No proof.",
      },
      { kind: "re_application", id: "x1", at, waiting: false, ...mapped, askedClass: "FORM 1", differingFields: ["class_name"], reviewed: null },
      {
        kind: "fee_paid",
        id: "p1",
        at,
        waiting: false,
        ...mapped,
        paymentType: "first_instalment",
        amount: 600000,
        recordedBy: "Example Accountant",
        first: true,
        open: true,
        currentStudent: false,
        beforeAnnouncing: false,
        gender: "Girl",
        seat: "KG 2 A",
        announced: null,
      },
      { kind: "refund", id: "rf1", at, waiting: false, ...mapped, amount: 300000, note: null, recordedBy: "Example Accountant" },
      { kind: "instalment_due", id: "2027:second", at, waiting: false, enrollmentYear: 2027, instalment: "second", students: 40, owing: 12 },
    ])
  })

  it("leaves out a kind it does not know, such as the agent rows from before", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const refund = { kind: "refund", id: "rf1", at, ...lead, amount: 1, note: null, recorded_by: null }
    const { supabase } = client({ data: { total: 2, rows: [{ kind: "agent_claim", id: "x", at }, refund] } })
    const result = await getHomeActivity(supabase, DAY, 1)
    expect(result.ok && result.data.rows.map((row) => row.kind)).toEqual(["refund"])
  })

  it("is forbidden when the database refuses the reader, and invalid_day for a day it refuses", async () => {
    expect(await getHomeActivity(client({ error: { message: "not_permitted" } }).supabase, DAY, 1)).toEqual({ ok: false, error: "forbidden" })
    expect(await getHomeActivity(client({ error: { message: "x", code: "42501" } }).supabase, DAY, 1)).toEqual({ ok: false, error: "forbidden" })
    expect(await getHomeActivity(client({ error: { message: "invalid" } }).supabase, "2026-11-16", 1)).toEqual({ ok: false, error: "invalid_day" })
    expect(await getHomeActivity(client({ error: { message: "bad date", code: "22007" } }).supabase, "2026-13-40", 1)).toEqual({
      ok: false,
      error: "invalid_day",
    })
  })

  it("is unavailable on any other error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await getHomeActivity(client({ error: { message: "boom", code: "XX000" } }).supabase, DAY, 1)).toEqual({ ok: false, error: "unavailable" })
  })

  it("asks no page beyond the last, so the offset fits the database's integer", async () => {
    const { supabase, rpc } = client({ data: { total: 3, rows: [] } })
    const result = await getHomeActivity(supabase, DAY, 214_748_366)
    expect(rpc).toHaveBeenCalledWith("home_activity", { day: DAY, row_offset: 999_990, row_limit: 10 })
    expect(result).toEqual({ ok: true, data: { rows: [], total: 3, page: 100_000, pageCount: 1 } })
  })

  it("reads an unreadable page as the first", async () => {
    const { supabase, rpc } = client({ data: { total: 0, rows: [] } })
    await getHomeActivity(supabase, DAY, Number.NaN)
    expect(rpc).toHaveBeenCalledWith("home_activity", { day: DAY, row_offset: 0, row_limit: 10 })
  })
})
