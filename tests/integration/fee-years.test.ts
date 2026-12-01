import { describe, expect, onTestFinished, test } from "vitest"

import { getFeeSchedule, saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { asSystem, signedIn } from "../support/db"
import { claimFeeYear, FEE_YEARS, NO_SCHEDULE_YEAR, noScheduleYear } from "../support/fee-years"
import { ACCOUNTANT } from "../support/fixtures"
import { classesWithoutSeatHolders } from "../support/stream-rows"
import { AMOUNTS, holder, named, open } from "../support/streams"

// The School fee tests' year allocator. The lock tests use a private key range
// of their own, far from any real year, so other test files claiming years at
// the same time can't take the keys these tests count on.

const PRIVATE = { first: 9101, last: 9103 }

async function claim(range = PRIVATE) {
  const held = await claimFeeYear(range)
  onTestFinished(held.release)
  return held
}

function amounts(nurseryDay: number): FeeAmounts {
  return {
    bands: {
      nursery: { day: nurseryDay, boarding: 3_000_000 },
      primary_lower: { day: 2_000_000, boarding: 3_100_000 },
      primary_upper: { day: 2_100_000, boarding: 3_300_000 },
      secondary: { day: 2_800_000, boarding: 4_300_000 },
    },
    split: { first: 40, second: 40, third: 20 },
    dueDates: { first: "2026-11-01", second: "2027-04-01", third: "2027-06-01" },
    minimumDeposit: 300_000,
    preFormOne: { day: 450_000, boarding: 580_000 },
  }
}

describe("claiming a fee test year", () => {
  test("claims made at once never share a year", async () => {
    const held = await Promise.all([claim(), claim(), claim()])
    expect(new Set(held.map((h) => h.year)).size).toBe(3)
  })

  test("fails straight away, rather than waiting, when every year is claimed", async () => {
    await Promise.all([claim(), claim(), claim()])
    const started = Date.now()
    await expect(claimFeeYear(PRIVATE)).rejects.toThrow(/Every fee test year from 9101 to 9103 is claimed/)
    expect(Date.now() - started).toBeLessThan(5_000)
  })

  test("a released year can be claimed again", async () => {
    const [first] = await Promise.all([claimFeeYear(PRIVATE), claim(), claim()])
    await expect(claimFeeYear(PRIVATE)).rejects.toThrow(/is claimed/)
    await first.release()
    await first.release()
    expect((await claim()).year).toBe(first.year)
  })

  test("hands out years in the shared range, never the no-schedule year", async () => {
    const { year } = await claim(FEE_YEARS)
    expect(year).toBeGreaterThanOrEqual(FEE_YEARS.first)
    expect(year).toBeLessThanOrEqual(FEE_YEARS.last)
    expect(year).not.toBe(NO_SCHEDULE_YEAR)
  })

  test("a year an earlier run left a schedule in is reused: saving replaces that schedule", async () => {
    const { year } = await claim(FEE_YEARS)
    const accountant = await signedIn(ACCOUNTANT)
    // The first save stands in for whatever an earlier run left.
    expect((await saveFeeAmounts(accountant, year, amounts(1_100_000))).ok).toBe(true)
    expect((await saveFeeAmounts(accountant, year, amounts(1_234_000))).ok).toBe(true)
    const schedule = await getFeeSchedule(accountant, year)
    expect(schedule.ok && schedule.data.bands.nursery.day).toBe(1_234_000)
  })

  test("the no-schedule year has no schedule", async () => {
    expect(await noScheduleYear()).toBe(NO_SCHEDULE_YEAR)
    expect(await getFeeSchedule(await signedIn(ACCOUNTANT), NO_SCHEDULE_YEAR)).toEqual({ ok: false, error: "not-found" })
  })
})

describe("a claimed year starts with no seat taken", () => {
  const CLASSES = ["DAY CARE", "KG 1", "KG 2", "STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7", "FORM 1", "FORM 2", "FORM 3"]

  test("claiming a year again declines the seat holders the last claim left and removes its streams", async () => {
    // Another file may claim the year in the moment between giving it back
    // and claiming it again; then the test starts over in another year.
    for (let attempt = 0; attempt < 5; attempt++) {
      // What a file that claimed the year before left committed: a current
      // student, a paying child and a stream that placed them, and another
      // current student whose seat the paying child took (an open lost seat
      // pointing at the stream; such a child holds no seat).
      const first = await claimFeeYear(FEE_YEARS)
      const year = first.year
      let current: string, paying: string, lost: string, lostSeat: string
      try {
        expect((await saveFeeAmounts(await signedIn(ACCOUNTANT), year, AMOUNTS)).ok).toBe(true)
        current = await asSystem(async (sql) => {
          const id = await addCurrentStudent(sql, year, "STD 3")
          await flushSeats(sql)
          return id
        })
        paying = await holder(year, "STD 4", "Boy", 3)
        const stream = await asSystem(async (sql) => {
          await named(sql)
          return open(sql, year, "STD 4", "A", "Mixed", 30)
        })
        const free = await classesWithoutSeatHolders(year, CLASSES)
        expect(free).not.toContain("STD 3")
        expect(free).not.toContain("STD 4")
        ;({ lost, lostSeat } = await asSystem(async (sql) => {
          const lost = await addCurrentStudent(sql, year, "STD 4")
          // Written by hand, as only a payment's claim opens one, with the
          // triggers off for this one row.
          await sql.query("set local session_replication_role = replica")
          const { rows } = await sql.query<{ id: string }>(
            `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes,
                                            taken_by_lead_id, taken_by_payment_id, rule)
             select $1, $2, 'STD 4', $3, 'A', 'Mixed', $4, p.id, 'orange'
             from public.school_fee_payments p where p.lead_id = $4 limit 1
             returning id`,
            [lost, year, stream.id, paying],
          )
          // The seat sync runs at commit; it must run with the triggers on.
          await sql.query("set local session_replication_role = origin")
          return { lost, lostSeat: rows[0].id }
        }))
      } finally {
        await first.release()
      }

      const again = await claimFeeYear({ first: year, last: year }).catch((error: Error) => {
        if (/is claimed/.test(error.message)) return null
        throw error
      })
      if (!again) continue
      onTestFinished(again.release)

      expect(await classesWithoutSeatHolders(year, CLASSES)).toEqual(CLASSES)
      const left = await asSystem(async (sql) => {
        const { rows } = await sql.query<{ streams: number; placed: number; declined: number; lost_seat: unknown }>(
          `select (select count(*)::int from public.streams where enrollment_year = $1) as streams,
                  (select count(*)::int from public.seat_placements where lead_id = any ($2)) as placed,
                  (select count(*)::int from public.leads where id = any ($2) and status = 'Declined') as declined,
                  (select jsonb_build_object('stream_id', stream_id, 'cleared_cause', cleared_cause)
                   from public.lost_seats where id = $3) as lost_seat`,
          [year, [current, paying, lost], lostSeat],
        )
        return rows[0]
      })
      expect(left).toEqual({ streams: 0, placed: 0, declined: 3, lost_seat: { stream_id: null, cleared_cause: "declined" } })
      return
    }
    throw new Error("Another file claimed the year each time it was given back")
  })
})
