import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, named, open, streamYears, today } from "../support/streams"

// What Record payment is told about the child who loses a seat (#590, slice
// C2, 20270223100100): why an orange seat can go (the parent gave no date,
// or missed the date), and the Total paid and School fee of the child the
// whole fee takes the seat of. Money only for staff with payments.view, the
// name only with leads.view. Every name is made up; each test runs in its
// own rolled-back transaction. The test years' first instalment was due on
// 2026-11-01, so an orange seat whose parent gave no date can go.

const yearAndClasses = streamYears()

// Records payments and sees no money. Every role holds leads.view (#622), so it sees names.
let RECORD_ONLY: FixtureStaff
beforeAll(async () => {
  // Both schools: with no school a role reaches no student (ADR 0011).
  RECORD_ONLY = await createThrowawayStaff(["payments.record", "school.primary", "school.secondary"])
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

async function wholeFeeOnly(sql: Client, leadId: string): Promise<{ blocked: boolean; whole_fee_only: boolean }> {
  await as(sql, ACCOUNTANT)
  try {
    return (await sql.query<{ o: { blocked: boolean; whole_fee_only: boolean } }>("select public.lead_seat_outlook($1) as o", [leadId])).rows[0].o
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
      // Only the whole fee can seat a newcomer now (Record payment's refusal at 50).
      expect(await wholeFeeOnly(sql, payer)).toMatchObject({ blocked: false, whole_fee_only: true })

      expect((await preview(sql, payer, "full_payment", fee)).loser).toEqual({
        lead_id: paidPart,
        admission_number: p.n,
        student_name: p.name,
        total_paid: 400_000,
        school_fee: fee,
        call: null,
        call_on: null,
      })
      // payments.record alone: the name, no money.
      expect((await preview(sql, payer, "full_payment", fee, RECORD_ONLY)).loser).toEqual({
        lead_id: paidPart,
        admission_number: p.n,
        student_name: p.name,
        total_paid: null,
        school_fee: null,
        call: null,
        call_on: null,
      })
      const recorded = await pay(sql, payer, "full_payment", fee, { case: "whole_fee", loser: paidPart }, RECORD_ONLY)
      expect(recorded?.loser).toMatchObject({ lead_id: paidPart, student_name: p.name, total_paid: null, school_fee: null })
    })
  })
})
