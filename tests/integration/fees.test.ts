import { randomInt } from "node:crypto"

import { describe, expect, test } from "vitest"

import {
  BAND_CLASSES,
  FEE_BANDS,
  getFeeSchedule,
  saveFeeAmounts,
  type FeeAmounts,
} from "@/lib/services/fees"
import { LEAD_CLASSES } from "@/lib/services/leads"

import { asSystem, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// The Fee schedule through the fees module, against local Supabase, signed in
// as each seeded role. Each test saves its own enrollment year, far from the
// seeded 2027, so tests never share a schedule.

// A year no schedule holds yet.
async function unusedYear(): Promise<number> {
  return inRolledBackTransaction(async (sql) => {
    for (;;) {
      const year = randomInt(2100, 3000)
      const taken = await sql.query("select 1 from public.fee_schedules where enrollment_year = $1", [year])
      if (taken.rowCount === 0) return year
    }
  })
}

function amounts(overrides: Partial<FeeAmounts> = {}): FeeAmounts {
  return {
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
    ...overrides,
  }
}

describe("saving a year's schedule", () => {
  test("the Accountant creates a schedule, and every staff member with payments.view reads it", async () => {
    const year = await unusedYear()
    const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), year, amounts())
    expect(saved).toEqual({ ok: true, data: null })

    for (const person of [ACCOUNTANT, MANAGER, ADMISSIONS]) {
      expect(await getFeeSchedule(await signedIn(person), year), person.roleName).toEqual({
        ok: true,
        data: { year, academicYearStart: null, ...amounts() },
      })
    }
  })
})

describe("refusals", () => {
  async function refused(changes: Partial<FeeAmounts> | ((a: FeeAmounts) => unknown), field: string) {
    const year = await unusedYear()
    const input = typeof changes === "function" ? changes(amounts()) : amounts(changes)
    expect(await saveFeeAmounts(await signedIn(ACCOUNTANT), year, input as FeeAmounts), field).toEqual({
      ok: false,
      error: { kind: "invalid", field },
    })
    expect(await getFeeSchedule(await signedIn(ACCOUNTANT), year), `${field} saved nothing`).toEqual({
      ok: false,
      error: "not-found",
    })
  }

  test("a split that doesn't add up to 100", async () => {
    await refused({ split: { first: 40, second: 40, third: 30 } }, "split")
    await refused({ split: { first: 30, second: 40, third: 20 } }, "split")
  })
})

describe("permissions", () => {
  test("the Admissions Manager and Admissions Staff can't change the amounts", async () => {
    const year = await unusedYear()
    for (const person of [MANAGER, ADMISSIONS]) {
      expect(await saveFeeAmounts(await signedIn(person), year, amounts()), person.roleName).toEqual({
        ok: false,
        error: { kind: "forbidden" },
      })
    }
    // Nor the seeded 2027 schedule.
    const before = await getFeeSchedule(await signedIn(MANAGER), 2027)
    expect((await saveFeeAmounts(await signedIn(MANAGER), 2027, amounts({ minimumDeposit: 1 }))).ok).toBe(false)
    expect(await getFeeSchedule(await signedIn(MANAGER), 2027)).toEqual(before)
    expect(await getFeeSchedule(await signedIn(ACCOUNTANT), year)).toEqual({ ok: false, error: "not-found" })
  })

  test("schedules and band amounts are never deleted, even by the database owner", async () => {
    const year = await unusedYear()
    await saveFeeAmounts(await signedIn(ACCOUNTANT), year, amounts())

    for (const table of ["fee_band_amounts", "fee_schedules"]) {
      await expect(
        asSystem((sql) => sql.query(`delete from public.${table} where enrollment_year = $1`, [year])),
        table,
      ).rejects.toThrow(/delete_refused/)
    }
    expect((await getFeeSchedule(await signedIn(ACCOUNTANT), year)).ok).toBe(true)
  })
})

describe("class bands", () => {
  test("every class falls in the band the school's fee schedule gives it", async () => {
    const accountant = await signedIn(ACCOUNTANT)
    for (const className of LEAD_CLASSES) {
      const { data, error } = await accountant.rpc("fee_band_of", { class_name: className })
      expect(error).toBeNull()
      const expected = FEE_BANDS.find((band) => BAND_CLASSES[band].includes(className))
      expect(data, className).toBe(expected)
    }
    expect(FEE_BANDS.flatMap((band) => BAND_CLASSES[band])).toEqual([...LEAD_CLASSES])
  })
})
