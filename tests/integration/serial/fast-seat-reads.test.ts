import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { addCurrentStudent, flushSeats } from "../../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../../support/db"
import { ACCOUNTANT, type FixtureStaff } from "../../support/fixtures"
import { asOwner, child, daysAgo, named, open, streamYears } from "../../support/streams"

// Faster seat reads (20270225100100): a role that sees no school reads no
// class and no name. Every name is made up.

const yearAndClasses = streamYears()

let NO_SCHOOL: FixtureStaff
beforeAll(async () => {
  NO_SCHOOL = await createThrowawayStaff(["payments.view"], { noSchool: true })
})

const RECORD = "select public.record_school_fee_payment($1, $2, $3, $4, $5, $6, $7) as r"

/** Records a payment through the Accountant; returns its id. No stream is open in the class yet, so no seat moves. */
async function pay(sql: Client, leadId: string, type: string, amount: number, paidOn: string): Promise<string> {
  await asOwner(sql)
  await actAsStaff(sql, ACCOUNTANT.id)
  const { rows } = await sql.query<{ r: { payment_id: string } }>(RECORD, [leadId, type, amount, paidOn, randomUUID(), null, null])
  await asOwner(sql)
  return rows[0].r.payment_id
}

type Waiting = { lead_id: string; student_name: string | null; priority: string | null; lost: boolean; current_student: boolean }
type YearClass = { class_name: string; free_for_boy: boolean; free_for_girl: boolean; free_for_any: boolean; waiting: Waiting[] }

describe("the faster seat reads", () => {

  test("show a role that sees no school no class and no name", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
    const waits = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await flushSeats(sql)
      await pay(sql, waits, "initial_deposit", 300_000, daysAgo(1))
      await named(sql)
      await open(sql, year, c, "A", "Boys", 1)
      await asOwner(sql)
      await actAsStaff(sql, NO_SCHOOL.id)
      const y = (await sql.query<{ y: { classes: YearClass[]; requests: unknown[] } }>("select public.year_streams($1) as y", [year])).rows[0].y
      expect([y.classes, y.requests]).toEqual([[], []])
    })
  })
})
