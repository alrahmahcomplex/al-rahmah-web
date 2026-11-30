import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { randomUUID } from "node:crypto"

import { recordPayment } from "@/lib/services/school-fee-payments"

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, MANAGER } from "../support/fixtures"
import { asOwner, child, daysAgo, holder, named, open, refusal, streamYears } from "../support/streams"

// The seat map (#581, slice A2): stream_seats(stream_id), one stream's seats
// desk by desk, for staff who may view payments. Names only for staff who
// may also view leads.

const yearAndClasses = streamYears()

// STD 1 and STD 2 are in the primary_lower band: 2,000,000 for a day child,
// 40% (800,000) for the first instalment, 300,000 for the deposit.
const PRIMARY = ["STD 1", "STD 2"]

type Row = {
  seat: number
  lead_id: string
  admission_number: string
  student_name: string | null
  kind: string
  locked: boolean
  current_student: boolean
  booked_on: string
  paid: string
  school_fee: number
}

describe("stream_seats", () => {
  test("lists the placed children in desk order, by when each booked, with their kind, padlock and payment", async () => {
    const { year, classes: [className] } = await yearAndClasses(1, PRIMARY)
    // Booked 9, 7 and 5 days ago; the order of creation is not the desk order.
    const taken = await holder(year, className, "Girl", 7, { payment: { type: "first_instalment", amount: 800_000 } })
    const full = await holder(year, className, "Boy", 5, { payment: { type: "full_payment", amount: 2_000_000 } })
    const booked = await holder(year, className, "Girl", 9)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const stream = await open(sql, year, className, "A", "Mixed", 5)
      const { rows } = await sql.query<Row>("select * from public.stream_seats($1)", [stream.id])
      expect(rows.map((r) => [r.seat, r.lead_id, r.kind, r.locked, r.current_student])).toEqual([
        [1, booked, "booked", false, false],
        [2, taken, "taken", false, false],
        [3, full, "taken", true, false],
      ])
      expect(rows.map((r) => [Number(r.paid), r.school_fee])).toEqual([
        [300_000, 2_000_000],
        [800_000, 2_000_000],
        [2_000_000, 2_000_000],
      ])
      for (const row of rows) {
        expect(row.admission_number).toMatch(/^ADMSN-\d+$/)
        expect(row.student_name).toMatch(/^Stream /)
      }
    })
  })

  test("keeps a child at the desk booked first when they later pay in full, and breaks a same-day tie by the payment recorded first", async () => {
    const { year, classes: [className] } = await yearAndClasses(1, PRIMARY)
    // Booked 9 days ago with a Deposit, then paid the rest 2 days ago: still the first desk, now locked.
    const early = await holder(year, className, "Girl", 9)
    const later = await holder(year, className, "Boy", 6, { payment: { type: "first_instalment", amount: 800_000 } })
    const rest = await recordPayment(await signedIn(ACCOUNTANT), early, { type: "second_instalment", amount: 1_700_000, paidOn: daysAgo(2) }, randomUUID())
    if (!rest.ok) throw new Error(`payment failed: ${JSON.stringify(rest.error)}`)
    // Two children booking on the same day: the one created first (the lower Admission Number) pays second.
    const createdFirst = await child(year, className, "Girl")
    const paysFirst = await holder(year, className, "Boy", 4)
    const late = await recordPayment(await signedIn(ACCOUNTANT), createdFirst, { type: "initial_deposit", amount: 300_000, paidOn: daysAgo(4) }, randomUUID())
    if (!late.ok) throw new Error(`payment failed: ${JSON.stringify(late.error)}`)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const stream = await open(sql, year, className, "A", "Mixed", 6)
      const { rows } = await sql.query<Row>("select * from public.stream_seats($1)", [stream.id])
      expect(rows.map((r) => [r.lead_id, r.kind, r.locked])).toEqual([
        [early, "taken", true],
        [later, "taken", false],
        [paysFirst, "booked", false],
        [createdFirst, "booked", false],
      ])
    })
  })

  test("leaves out the children of other streams and the ones still waiting", async () => {
    const { year, classes: [className] } = await yearAndClasses(1, PRIMARY)
    const first = await holder(year, className, "Girl", 8)
    const second = await holder(year, className, "Girl", 6)
    const third = await holder(year, className, "Girl", 4)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, className, "A", "Mixed", 1)
      const b = await open(sql, year, className, "B", "Mixed", 1)
      const seatsOf = async (id: string) => (await sql.query<Row>("select * from public.stream_seats($1)", [id])).rows.map((r) => r.lead_id)
      expect(await seatsOf(a.id)).toEqual([first])
      expect(await seatsOf(b.id)).toEqual([second])
      // The third waits for a stream and sits in neither.
      expect([...(await seatsOf(a.id)), ...(await seatsOf(b.id))]).not.toContain(third)
    })
  })

  test("gives names only to staff who may view leads, and refuses staff who may not view payments", async () => {
    const { year, classes: [className] } = await yearAndClasses(1, PRIMARY)
    await holder(year, className, "Boy", 3)
    const paymentsOnly = await createThrowawayStaff(["payments.view"])
    const leadsOnly = await createThrowawayStaff(["leads.view"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const stream = await open(sql, year, className, "A", "Mixed", 2)
      await asOwner(sql)
      await actAsStaff(sql, paymentsOnly.id)
      const { rows } = await sql.query<Row>("select * from public.stream_seats($1)", [stream.id])
      expect(rows).toHaveLength(1)
      expect(rows[0].student_name).toBeNull()
      expect(rows[0].admission_number).toMatch(/^ADMSN-\d+$/)

      await asOwner(sql)
      await actAsStaff(sql, leadsOnly.id)
      expect(await refusal(sql, "select * from public.stream_seats($1)", [stream.id])).toBe("not_permitted")

      await asOwner(sql)
      await sql.query("set local role anon")
      expect(await refusal(sql, "select * from public.stream_seats($1)", [stream.id])).toMatch(/not_permitted|permission denied/)

      await asOwner(sql)
      await actAsStaff(sql, MANAGER.id)
      expect(await refusal(sql, "select * from public.stream_seats($1)", ["5a5a0000-0000-4000-8000-0000000005ff"])).toBe("stream_not_found")
    })
  })
})
