import { randomInt } from "node:crypto"

import { describe, expect, test } from "vitest"

import {
  getFeeSchedule,
  saveFeeAmounts,
  setAcademicYear,
  type AcademicYearSeen,
  type FeeAmounts,
} from "@/lib/services/fees"

import {
  inRolledBackTransaction,
  signedIn,
} from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SECOND_MANAGER } from "../support/fixtures"

// The Academic-year start through the fees module, against local Supabase,
// signed in as each seeded role. Each test works on a year of its own, far
// from the seeded 2027, which the Accountant creates first.
//
// Seats are counted in streams since the activation migration (#449):
// set_academic_year sets the start alone and refuses any seats it is sent
// (20270116100100). class_seats keeps the seats set before then.

const AMOUNTS: FeeAmounts = {
  bands: {
    nursery: { day: 1_100_000, boarding: 3_000_000 },
    primary_lower: { day: 2_000_000, boarding: 3_000_000 },
    primary_upper: { day: 2_100_000, boarding: 3_300_000 },
    secondary: { day: 2_800_000, boarding: 4_300_000 },
  },
  split: { first: 40, second: 40, third: 20 },
  dueDates: { first: "2026-11-01", second: "2027-04-01", third: "2027-06-01" },
  minimumDeposit: 300_000,
  preFormOne: { day: 450_000, boarding: 580_000 },
}

async function unusedYear(): Promise<number> {
  return inRolledBackTransaction(async (sql) => {
    for (;;) {
      const year = randomInt(2100, 3000)
      const taken = await sql.query("select 1 from public.fee_schedules where enrollment_year = $1", [year])
      if (taken.rowCount === 0) return year
    }
  })
}

// A year the Accountant has created a schedule for.
async function scheduledYear(): Promise<number> {
  const year = await unusedYear()
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), year, AMOUNTS)
  if (!saved.ok) throw new Error("schedule not created")
  return year
}

// The year's saved start.
async function read(year: number) {
  const schedule = await getFeeSchedule(await signedIn(ACCOUNTANT), year)
  if (!schedule.ok) throw new Error("schedule not read")
  return schedule.data.academicYearStart
}

// What a form opened now would show: the saved start, or nothing for a year
// with no schedule.
async function seenNow(year: number): Promise<AcademicYearSeen> {
  const schedule = await getFeeSchedule(await signedIn(ACCOUNTANT), year)
  return { start: schedule.ok ? schedule.data.academicYearStart : null }
}

// Saves from a fresh read, so nothing is stale.
async function saveFresh(
  client: Parameters<typeof setAcademicYear>[0],
  year: number,
  settings: Parameters<typeof setAcademicYear>[2],
) {
  return setAcademicYear(client, year, settings, await seenNow(year))
}

describe("refusals", () => {
  async function refused(year: number, settings: Parameters<typeof saveFresh>[2], field: string) {
    const before = await read(year)
    expect(await saveFresh(await signedIn(MANAGER), year, settings), field).toEqual({
      ok: false,
      error: { kind: "invalid", field },
    })
    expect(await read(year), `${field} saved nothing`).toEqual(before)
  }

  test("a start, once set, can't be cleared", async () => {
    const year = await scheduledYear()
    await saveFresh(await signedIn(MANAGER), year, { start: `${year}-01-11` })
    await refused(year, { start: null }, "academic_year_start")
  })
})

describe("permissions", () => {
  test("the Accountant and Admissions Staff can't set the start", async () => {
    const year = await scheduledYear()
    for (const person of [ACCOUNTANT, ADMISSIONS]) {
      expect(await saveFresh(await signedIn(person), year, { start: `${year}-01-11` }), person.roleName).toEqual({
        ok: false,
        error: { kind: "forbidden" },
      })
    }
    expect(await read(year)).toBeNull()
  })
})

describe("two Managers editing the same year", () => {
  test("a start changed from an older view is refused, and the newer start stays", async () => {
    const year = await scheduledYear()
    const opened = await seenNow(year)
    await setAcademicYear(await signedIn(MANAGER), year, { start: `${year}-01-11` }, opened)

    expect(await setAcademicYear(await signedIn(SECOND_MANAGER), year, { start: `${year}-01-04` }, opened)).toEqual({
      ok: false,
      error: { kind: "stale", field: "academic_year_start" },
    })
    expect(await read(year)).toBe(`${year}-01-11`)
  })
})
