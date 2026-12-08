import { randomInt, randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"

import { getLeadsByClass, type LeadsByClass, type Period } from "@/lib/services/dashboard"
import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead, LEAD_CLASSES, updateLeadDetails } from "@/lib/services/leads"

import { anonClient, asSystem, createThrowawayStaff, secretClient, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// Leads by enrollment class against local Supabase. Counts are filtered to
// Enrollment year 2031, the dashboard's own fixtures in
// supabase/seeds/95_dashboard.sql, so no other test's leads shift them.

const YEAR = 2031
const thisYear = Number(tanzaniaToday().slice(0, 4))
// A year a correction may move a lead into (this year or the next two) that
// isn't the fixtures' year, whenever the test runs.
const otherYear = [thisYear + 1, thisYear + 2, thisYear].find((year) => year !== YEAR)!

async function byClass(supabase: SupabaseClient, period: Period, enrollmentYear: number | null = YEAR): Promise<LeadsByClass> {
  const result = await getLeadsByClass(supabase, { period, enrollmentYear })
  if (!result.ok) throw new Error(`count refused: ${result.error}`)
  return result.data
}

// Only the classes with leads, for a short expectation.
function nonZero(counts: LeadsByClass): Record<string, number> {
  return Object.fromEntries(counts.classes.filter((row) => row.count > 0).map((row) => [row.className, row.count]))
}

const date = (anchor: string): Period => ({ kind: "date", anchor })
const week = (anchor: string): Period => ({ kind: "week", anchor })
const month = (anchor: string): Period => ({ kind: "month", anchor })

describe("Leads by enrollment class", () => {
  test("lists every class in school order, zeros included, with the total", async () => {
    const counts = await byClass(await signedIn(MANAGER), { kind: "all" })

    expect(counts.classes.map((row) => row.className)).toEqual([...LEAD_CLASSES])
    expect(counts.classes.map((row) => row.count)).toEqual([
      1, // DAY CARE
      2, // KG 1
      1, // KG 2
      3, // STD 1
      5, // STD 2
      5, // STD 3
      4, // STD 4
      2, // STD 5
      1, // STD 6
      0, // STD 7
      2, // FORM 1
      1, // FORM 2
      0, // FORM 3
      0, // FORM 4
    ])
    expect(counts.total).toBe(27)
  })

  test("a lead created at 00:30 on a Monday in Tanzania counts on the Monday", async () => {
    // ADMSN-31013: 00:30 on Monday 28 September, 21:30 on the Sunday in UTC.
    const manager = await signedIn(MANAGER)
    expect((await byClass(manager, date("2026-09-28"))).total).toBe(1)
    // ADMSN-31012, at 23:30 on the Sunday, stays on the Sunday.
    expect((await byClass(manager, date("2026-09-27"))).total).toBe(1)
    expect((await byClass(manager, week("2026-09-28"))).total).toBe(1)
  })

  test("a corrected class or Enrollment year moves the lead", async () => {
    // A lead of the test's own, from the Admission form so it has no visit and
    // the Visited leads tests never see it, created in May 2026, a month no
    // fixture uses. It leaves 2031 at the end and stays out of it, so no
    // fixture is touched and no run's leftovers reach the 2031 counts.
    const staff = await signedIn(ADMISSIONS)
    const may = month("2026-05-01")
    expect((await byClass(staff, may)).total).toBe(0)
    const created = await createLead(secretClient(), {
      guardian: {
        contact: { fullName: "Class Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
      },
      student: { fullName: `Class Pupil ${randomUUID().slice(0, 8)}`, className: "FORM 1", enrollmentYear: otherYear, dayOrBoarding: "Day" },
      start: { kind: "admission-form" },
    })
    if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
    const lead = created.data.leadId
    await asSystem((sql) =>
      sql.query("update public.leads set enrollment_year = $2, created_at = '2026-05-12T06:00:00Z' where id = $1", [lead, YEAR]),
    )
    try {
      expect(nonZero(await byClass(staff, may))).toEqual({ "FORM 1": 1 })

      expect((await updateLeadDetails(staff, lead, { className: "FORM 3" })).ok).toBe(true)
      expect(nonZero(await byClass(staff, may))).toEqual({ "FORM 3": 1 })

      // Out of 2031, into a year a correction allows.
      const before = (await byClass(staff, may, otherYear)).classes.find((row) => row.className === "FORM 3")!.count
      expect((await updateLeadDetails(staff, lead, { enrollmentYear: otherYear })).ok).toBe(true)
      expect((await byClass(staff, may)).total).toBe(0)
      expect((await byClass(staff, may, otherYear)).classes.find((row) => row.className === "FORM 3")!.count).toBe(before + 1)
    } finally {
      // A failed run must not leave its lead in 2031 for the next one to count.
      await asSystem((sql) =>
        sql.query("update public.leads set enrollment_year = $2 where id = $1 and enrollment_year = $3", [lead, otherYear, YEAR]),
      )
    }
  })
})

describe("who may read Leads by enrollment class", () => {
  test("a role that sees no school is shown zeros", async () => {
    const supabase = await signedIn(await createThrowawayStaff(["payments.view"], { noSchool: true }))
    expect(await getLeadsByClass(supabase, { period: { kind: "all" }, enrollmentYear: null })).toEqual({
      ok: true,
      data: { classes: LEAD_CLASSES.map((className) => ({ className, count: 0 })), total: 0 },
    })
  })

  test("a visitor who is not signed in cannot call the function", async () => {
    const anon = anonClient()
    const rows = await anon.rpc("dashboard_leads_by_class", { period_kind: "all", anchor: null, enrollment_year: null })
    expect(rows.error?.code).toBe("42501")
    expect(await getLeadsByClass(anon, { period: { kind: "all" }, enrollmentYear: null })).toEqual({ ok: false, error: "forbidden" })
  })
})
