import { Client } from "pg"
import { describe, expect, onTestFinished, test } from "vitest"

import { getFeeSchedule, saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { asSystem, signedIn } from "../support/db"
import { claimFeeYear, FEE_YEARS, NO_SCHEDULE_YEAR, noScheduleYear } from "../support/fee-years"
import { ACCOUNTANT } from "../support/fixtures"
import { classesWithoutSeatHolders, clearSeats } from "../support/stream-rows"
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

  test("the claim declines the seat holders an earlier claim left and removes its streams", async () => {
    // What a file that claimed the year before left committed: a current
    // student, a paying child and a stream that placed them.
    const { year } = await claim(FEE_YEARS)
    expect((await saveFeeAmounts(await signedIn(ACCOUNTANT), year, AMOUNTS)).ok).toBe(true)
    const current = await asSystem(async (sql) => {
      const id = await addCurrentStudent(sql, year, "STD 3")
      await flushSeats(sql)
      return id
    })
    const paying = await holder(year, "STD 4", "Boy", 3)
    await asSystem(async (sql) => {
      await named(sql)
      await open(sql, year, "STD 4", "A", "Mixed", 30)
    })
    expect(await classesWithoutSeatHolders(year, CLASSES)).not.toContain("STD 3")

    // claimFeeYear runs this on its own connection once the year is its own.
    const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await sql.connect()
    try {
      await clearSeats(sql, year)
    } finally {
      await sql.end()
    }

    expect(await classesWithoutSeatHolders(year, CLASSES)).toEqual(CLASSES)
    const left = await asSystem(async (sql) => {
      const { rows } = await sql.query<{ streams: number; placed: number; declined: number }>(
        `select (select count(*)::int from public.streams where enrollment_year = $1) as streams,
                (select count(*)::int from public.seat_placements where lead_id = any ($2)) as placed,
                (select count(*)::int from public.leads where id = any ($2) and status = 'Declined') as declined`,
        [year, [current, paying]],
      )
      return rows[0]
    })
    expect(left).toEqual({ streams: 0, placed: 0, declined: 2 })
  })
})
