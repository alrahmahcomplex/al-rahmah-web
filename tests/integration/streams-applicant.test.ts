import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { actAsStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS } from "../support/fixtures"
import { asOwner, child, named, open, placements, refusal, streamYears, today } from "../support/streams"

// Streams, slice 5b (#449): the applicant page's reads once streams are on.
// What a Boy or girl correction would do to a placed child's seat, and three
// rules Record payment leans on: a Pre-Form One fee is never refused, a
// retried payment is not refused, and the seat outlook needs both leads.view
// and payments.view.

const yearAndClasses = streamYears()

async function pay(sql: Client, leadId: string, amount: number, requestId = randomUUID()) {
  await asOwner(sql)
  await actAsStaff(sql, ACCOUNTANT.id)
  try {
    await sql.query("select public.record_school_fee_payment($1, 'initial_deposit', $2, $3, $4)", [leadId, amount, today, requestId])
  } finally {
    await asOwner(sql)
  }
}

// The refusal a payment meets, or "no refusal"; it is rolled back either way.
async function record(sql: Client, leadId: string, type: string, amount: number, requestId = randomUUID()): Promise<string> {
  await asOwner(sql)
  await actAsStaff(sql, ACCOUNTANT.id)
  try {
    return await refusal(sql, "select public.record_school_fee_payment($1, $2, $3, $4, $5)", [leadId, type, amount, today, requestId])
  } finally {
    await asOwner(sql)
  }
}

describe("Record payment once streams are on", () => {
  test("a Pre-Form One fee is never refused while no stream can take the child", async () => {
    const { year, classes: [form1] } = await yearAndClasses(1, ["FORM 1"])
    const id = await child(year, form1, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, form1, "A", "Girls", 1)
      await asOwner(sql)
      await actAsStaff(sql, ADMISSIONS.id)
      await sql.query("select public.set_pre_form_one($1, true)", [id])
      expect(await record(sql, id, "initial_deposit", 300_000)).toBe("needs_new_stream")
      expect(await record(sql, id, "pre_form_one_fee", 450_000)).toBe("no refusal")
    })
  })

  test("a payment retried with the same request id is not refused, though it took the last seat", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const id = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const requestId = randomUUID()
      await pay(sql, id, 300_000, requestId)
      expect(await placements(sql, [id])).toEqual({ [id]: "A" })
      expect(await record(sql, id, "initial_deposit", 300_000, requestId)).toBe("no refusal")
      const { rows } = await sql.query<{ n: string }>("select count(*) as n from public.school_fee_payments where lead_id = $1", [id])
      expect(Number(rows[0].n)).toBe(1)
    })
  })
})
