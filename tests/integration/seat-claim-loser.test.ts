import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, daysAgo, named, open, streamYears, today } from "../support/streams"

// What Record payment is told about the child who loses a seat (#590, slice
// C2, 20270223100100): why an orange seat can go (the parent gave no date,
// or missed the date), and the Total paid and School fee of the child the
// whole fee takes the seat of. Money only for staff with payments.view, the
// name only with leads.view. Every name is made up; each test runs in its
// own rolled-back transaction. The test years' first instalment was due on
// 2026-11-01, so an orange seat whose parent gave no date can go.

const yearAndClasses = streamYears()

// Records payments, sees no money and no names.
let RECORD_ONLY: FixtureStaff
// Records and reads payments, sees no names.
let PAYMENTS_ONLY: FixtureStaff
beforeAll(async () => {
  RECORD_ONLY = await createThrowawayStaff(["payments.record"])
  PAYMENTS_ONLY = await createThrowawayStaff(["payments.record", "payments.view"])
})

type Loser = {
  lead_id: string
  admission_number: string
  student_name: string | null
  total_paid: number | null
  school_fee: number | null
  call: string | null
  call_on: string | null
}
type Seat = { case: string; loser: Loser | null }

async function as(sql: Client, staff: { id: string }) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
}

async function preview(sql: Client, leadId: string, type: string, amount: number, staff: { id: string } = ACCOUNTANT): Promise<Seat> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ p: { seat: Seat } }>("select public.preview_school_fee_payment($1, $2, $3, $4) as p", [leadId, type, amount, today])
    return rows[0].p.seat
  } finally {
    await asOwner(sql)
  }
}

async function pay(
  sql: Client,
  leadId: string,
  type: string,
  amount: number,
  expected: { case: string; loser: string | null } | null = null,
  staff: { id: string } = ACCOUNTANT,
): Promise<Seat | null> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ r: { seat: Seat | null } }>("select public.record_school_fee_payment($1, $2, $3, $4, $5, $6, $7) as r", [
      leadId, type, amount, today, randomUUID(), expected?.case ?? null, expected?.loser ?? null,
    ])
    return rows[0].r.seat
  } finally {
    await asOwner(sql)
  }
}

async function noDateCall(sql: Client, leadId: string) {
  await as(sql, ADMISSIONS)
  try {
    await sql.query("select public.record_seat_call($1, 'orange', 'no_date', null, null, $2)", [leadId, randomUUID()])
  } finally {
    await asOwner(sql)
  }
}

async function lead(sql: Client, id: string) {
  return (await sql.query<{ n: string; name: string }>("select admission_number as n, student_name as name from public.leads where id = $1", [id])).rows[0]
}

async function feeOf(sql: Client, leadId: string): Promise<number> {
  return (await sql.query<{ school_fee: number }>("select school_fee from public.lead_fee_amounts($1)", [leadId])).rows[0].school_fee
}

describe("an orange seat that goes", () => {
  test("says the parent gave no date, with the day of that call, before and after the payment", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const orange = await addCurrentStudent(sql, year, c)
      await flushSeats(sql)
      await noDateCall(sql, orange)
      const o = await lead(sql, orange)

      expect((await preview(sql, payer, "initial_deposit", 300_000)).loser).toEqual({
        lead_id: orange,
        admission_number: o.n,
        student_name: o.name,
        total_paid: 0,
        school_fee: await feeOf(sql, orange),
        call: "no_date",
        call_on: tanzaniaToday(),
      })
      // After the claim the child no longer sits there; the call still reads.
      const recorded = await pay(sql, payer, "initial_deposit", 300_000, { case: "orange", loser: orange })
      expect(recorded).toMatchObject({ case: "orange", loser: { lead_id: orange, call: "no_date", call_on: tanzaniaToday() } })
    })
  })

  test("says the parent missed the date, with that date", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const orange = await addCurrentStudent(sql, year, c)
      await flushSeats(sql)
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(
        `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, promised_on, called_by, recorded_at, request_id)
         values ($1, $2, 'orange', 'pays_by_date', $3, $4, now() - interval '10 days', $5)`,
        [orange, year, daysAgo(5), ADMISSIONS.id, randomUUID()],
      )
      expect((await preview(sql, payer, "initial_deposit", 300_000)).loser).toMatchObject({ call: "missed", call_on: daysAgo(5) })
    })
  })
})

describe("the whole fee at 50", () => {
  test("names what the child who loses the seat paid of their fee, only to staff who may view payments; no call", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["FORM 1", "FORM 2", "FORM 3"])
    const payer = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 50)
      const paidPart = await addCurrentStudent(sql, year, c)
      for (let i = 0; i < 49; i++) await addCurrentStudent(sql, year, c)
      await flushSeats(sql)
      await pay(sql, paidPart, "initial_deposit", 400_000)
      const fee = await feeOf(sql, paidPart)
      const p = await lead(sql, paidPart)

      expect((await preview(sql, payer, "full_payment", fee)).loser).toEqual({
        lead_id: paidPart,
        admission_number: p.n,
        student_name: p.name,
        total_paid: 400_000,
        school_fee: fee,
        call: null,
        call_on: null,
      })
      // payments.view without leads.view: the money, no name.
      expect((await preview(sql, payer, "full_payment", fee, PAYMENTS_ONLY)).loser).toMatchObject({
        student_name: null,
        total_paid: 400_000,
        school_fee: fee,
      })
      // payments.record alone: neither.
      expect((await preview(sql, payer, "full_payment", fee, RECORD_ONLY)).loser).toEqual({
        lead_id: paidPart,
        admission_number: p.n,
        student_name: null,
        total_paid: null,
        school_fee: null,
        call: null,
        call_on: null,
      })
      const recorded = await pay(sql, payer, "full_payment", fee, { case: "whole_fee", loser: paidPart }, RECORD_ONLY)
      expect(recorded?.loser).toMatchObject({ lead_id: paidPart, student_name: null, total_paid: null, school_fee: null })
    })
  })
})
