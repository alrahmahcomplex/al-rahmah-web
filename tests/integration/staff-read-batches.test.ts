import type { Client } from "pg"
import { beforeAll, describe, expect, test } from "vitest"

import { getBellCounts } from "@/lib/services/bell-counts"
import { getMetricCounts, type DashboardMetric } from "@/lib/services/dashboard"
import { listInterviewYearCounts } from "@/lib/services/interview-list"
import { listYearReleaseStatus } from "@/lib/services/result-release"

import { actAsStaff, anonClient, createThrowawayStaff, inOneSnapshot, signedIn, whileUnchanged } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER, type FixtureStaff } from "../support/fixtures"

// The batched reads behind the Interviews screen, the staff bell and the
// Reports tiles (supabase/migrations/20270224100700_staff_read_batches.sql).
// Each must answer what the reads it replaces answer, in the same snapshot,
// and refuse whom those refused. Comparisons run inside one repeatable-read
// transaction acting as the staff member, so tests running alongside can't
// move a count between the two reads.

type Throwaway = FixtureStaff & { roleId: string }

// A role that sees no school, with payments.view.
let noSchool: Throwaway
let discountsOnly: Throwaway
let reopeningsOnly: Throwaway
let reopeningsWithLeads: Throwaway

beforeAll(async () => {
  ;[noSchool, discountsOnly, reopeningsOnly, reopeningsWithLeads] = await Promise.all([
    createThrowawayStaff(["payments.view"], { noSchool: true }),
    createThrowawayStaff(["discounts.approve"]),
    createThrowawayStaff(["reopenings.approve"], { noSchool: true }),
    createThrowawayStaff(["reopenings.approve", "leads.view"]),
  ])
})

// Runs `work` as the staff member, in one snapshot that is rolled back.
function asStaffInOneSnapshot<T>(staffId: string, work: (sql: Client) => Promise<T>): Promise<T> {
  return inOneSnapshot(async (sql) => {
    await actAsStaff(sql, staffId)
    return work(sql)
  })
}

// ---------------------------------------------------------------------------
// Interviews
// ---------------------------------------------------------------------------

describe("the Interviews screen's year counts and release status", () => {
  test("count each year's registrations, as interview_years and a count per year do", async () => {
    const { counted, expected } = await asStaffInOneSnapshot(ADMISSIONS.id, async (sql) => ({
      counted: (await sql.query("select enrollment_year, interview_count::int from public.interview_year_counts()")).rows,
      expected: (
        await sql.query(
          `select y.year as enrollment_year,
                  (select count(*) from public.interviews i where i.serial_year = y.year)::int as interview_count
           from public.interview_years() as y(year)`,
        )
      ).rows,
    }))
    expect(counted.length).toBeGreaterThan(0)
    expect(counted).toEqual(expected)
  })

  test("give every year's registrations the status interview_release_status gives them", async () => {
    const { years, mismatches } = await asStaffInOneSnapshot(MANAGER.id, async (sql) => {
      const years = (await sql.query<{ year: number }>("select y as year from public.interview_years() y")).rows.map((row) => row.year)
      const mismatches = (
        await sql.query(
          `select y.year, a.*, b.*
           from unnest($1::int[]) as y(year)
           cross join lateral (
               select coalesce(jsonb_agg(to_jsonb(s) order by s.interview_id), '[]') as of_year
               from public.interview_release_status_of_year(y.year) s
           ) a
           cross join lateral (
               select coalesce(jsonb_agg(to_jsonb(s) order by s.interview_id), '[]') as by_ids
               from public.interview_release_status(array(select i.id from public.interviews i where i.serial_year = y.year)) s
           ) b
           where a.of_year is distinct from b.by_ids or jsonb_array_length(a.of_year) <> (select count(*) from public.interviews i where i.serial_year = y.year)`,
          [years],
        )
      ).rows
      return { years, mismatches }
    })
    expect(years.length).toBeGreaterThan(0)
    expect(mismatches).toEqual([])
  })

  test("read a year bigger than one request in pages, missing and repeating none", async () => {
    const accountant = await signedIn(ACCOUNTANT)
    const { state, result } = await whileUnchanged(
      async (sql) =>
        (
          await sql.query<{ ids: string[] }>(
            "select coalesce(array_agg(id::text order by id), '{}') as ids from public.interviews where serial_year = 2027",
          )
        ).rows[0].ids,
      async () => Promise.all([listYearReleaseStatus(accountant, 2027), listYearReleaseStatus(accountant, 2027, { chunk: 2 })]),
    )
    const [whole, paged] = result
    expect(whole.ok && paged.ok).toBe(true)
    if (!whole.ok || !paged.ok) return
    expect(state.length).toBeGreaterThan(2)
    expect([...whole.data.keys()].sort()).toEqual(state)
    expect([...paged.data.keys()].sort()).toEqual(state)
  })

  test("show nothing to a visitor, a deactivated staff member, or a role that sees no school", async () => {
    for (const client of [anonClient(), await signedIn(DEACTIVATED)]) {
      expect(await listInterviewYearCounts(client)).toEqual({ ok: true, data: [] })
      expect(await listYearReleaseStatus(client, 2027)).toEqual({ ok: false, error: "forbidden" })
      expect(await listYearReleaseStatus(client, 2099)).toEqual({ ok: false, error: "forbidden" })
    }
    const blind = await signedIn(noSchool)
    expect(await listInterviewYearCounts(blind)).toEqual({ ok: true, data: [] })
    expect(await listYearReleaseStatus(blind, 2027)).toEqual({ ok: true, data: new Map() })
  })

  test("reject invalid page bounds on interview_release_status_of_year, and still refuse a deactivated staff member first", async () => {
    for (const args of [
      [2027, 0, 0],
      [2027, 1001, 0],
      [2027, null, 0],
      [2027, 10, -1],
      [2027, 10, null],
    ]) {
      await expect(
        asStaffInOneSnapshot(MANAGER.id, (sql) =>
          sql.query("select * from public.interview_release_status_of_year($1, $2, $3)", args),
        ),
      ).rejects.toThrow("invalid")
    }
    await expect(
      asStaffInOneSnapshot(DEACTIVATED.id, (sql) =>
        sql.query("select * from public.interview_release_status_of_year($1, $2, $3)", [2027, 0, -1]),
      ),
    ).rejects.toThrow("forbidden")
  })
})

// ---------------------------------------------------------------------------
// The bell
// ---------------------------------------------------------------------------

type BellRow = { pending_discounts: number | null; pending_reopenings: number | null }

async function bellRow(sql: Client): Promise<BellRow> {
  // The access requests it also counts are tested in access-requests.test.ts.
  return (await sql.query<BellRow>("select pending_discounts, pending_reopenings from public.staff_bell_counts()")).rows[0]
}

describe("the bell's counts", () => {
  test("count every Pending discount request, Sibling ones too, and every Pending reopening request, as the queues do", async () => {
    const { bell, queues } = await asStaffInOneSnapshot(MANAGER.id, async (sql) => ({
      bell: await bellRow(sql),
      queues: (
        await sql.query<BellRow>(
          `select (jsonb_array_length(public.pending_discount_requests()) + jsonb_array_length(public.pending_sibling_requests()))::int as pending_discounts,
                  public.pending_reopening_request_count() as pending_reopenings`,
        )
      ).rows[0],
    }))
    expect(bell).toEqual(queues)
    // The seeds hold a Pending Staff child request (supabase/seeds/90_fees.sql) unless a test has decided it.
    expect(bell.pending_discounts).toEqual(expect.any(Number))
    expect(bell.pending_reopenings).toEqual(expect.any(Number))
  })

  test("count discount requests for a role that approves them without viewing leads, and no reopening requests", async () => {
    const { bell, queue } = await asStaffInOneSnapshot(discountsOnly.id, async (sql) => ({
      bell: await bellRow(sql),
      queue: (
        await sql.query<{ n: number }>(
          "select (jsonb_array_length(public.pending_discount_requests()) + jsonb_array_length(public.pending_sibling_requests()))::int as n",
        )
      ).rows[0].n,
    }))
    expect(bell).toEqual({ pending_discounts: queue, pending_reopenings: null })
  })

  test("count reopening requests as the queue does, and none for a role that sees no school", async () => {
    const withLeads = await asStaffInOneSnapshot(reopeningsWithLeads.id, async (sql) => ({
      bell: await bellRow(sql),
      queue: (await sql.query<{ n: number }>("select public.pending_reopening_request_count() as n")).rows[0].n,
    }))
    expect(withLeads.bell).toEqual({ pending_discounts: null, pending_reopenings: withLeads.queue })
    expect(await asStaffInOneSnapshot(reopeningsOnly.id, bellRow)).toEqual({ pending_discounts: null, pending_reopenings: 0 })
  })

  test("read through the service, with nothing for staff who decide no requests and none for a role that sees no school", async () => {
    const manager = await getBellCounts(await signedIn(MANAGER))
    expect(manager).toEqual({ ok: true, data: { discountRequests: expect.any(Number), reopeningRequests: expect.any(Number), accessRequests: 0 } })
    for (const person of [ADMISSIONS, ACCOUNTANT, DEACTIVATED]) {
      expect(await getBellCounts(await signedIn(person)), person.name).toEqual({ ok: true, data: { discountRequests: null, reopeningRequests: null, accessRequests: 0 } })
    }
    expect(await getBellCounts(await signedIn(discountsOnly))).toEqual({ ok: true, data: { discountRequests: expect.any(Number), reopeningRequests: null, accessRequests: 0 } })
    expect(await getBellCounts(await signedIn(reopeningsOnly))).toEqual({ ok: true, data: { discountRequests: null, reopeningRequests: 0, accessRequests: 0 } })
  })

  test("refuse a visitor", async () => {
    expect(await getBellCounts(anonClient())).toEqual({ ok: false, error: "unavailable" })
  })
})

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

const METRICS: DashboardMetric[] = [
  "visited_leads",
  "interviewed_leads",
  "passed_interviews",
  "conditional_interviews",
  "failed_interviews",
  "enrolled_students",
]

// Every metric under each filter the tiles offer: all time, each period
// kind, every year and one year.
const ASKED = METRICS.flatMap((metric) =>
  [
    { period_kind: "all", anchor: null, enrollment_year: null },
    { period_kind: "date", anchor: "2026-11-05", enrollment_year: 2027 },
    { period_kind: "week", anchor: "2026-11-05", enrollment_year: null },
    { period_kind: "month", anchor: "2026-11-05", enrollment_year: 2031 },
    { period_kind: "year", anchor: "2026-11-05", enrollment_year: null },
  ].map((filters) => ({ metric, ...filters })),
)

describe("the Reports tiles' counts", () => {
  test("count each tile as dashboard_count does, in the order asked", async () => {
    const { batched, single } = await asStaffInOneSnapshot(MANAGER.id, async (sql) => ({
      batched: (await sql.query("select * from public.dashboard_counts($1::jsonb)", [JSON.stringify(ASKED)])).rows,
      single: await (async () => {
        const counts: string[] = []
        for (const each of ASKED) {
          const { rows } = await sql.query<{ n: string }>("select public.dashboard_count($1, $2, $3::date, $4::int) as n", [
            each.metric,
            each.period_kind,
            each.anchor,
            each.enrollment_year,
          ])
          counts.push(rows[0].n)
        }
        return counts
      })(),
    }))
    expect(batched).toEqual(
      single.map((count, i) => ({ request_index: i, metric_count: count, error_code: null, error_message: null })),
    )
  })

  test("give a refused tile its own error and count the others", async () => {
    const asked = [
      { metric: "visited_leads", period_kind: "month", anchor: "2026-02-30", enrollment_year: null },
      { metric: "visited_leads", period_kind: "all", anchor: null, enrollment_year: null },
      { metric: "no_such_metric", period_kind: "all", anchor: null, enrollment_year: null },
      { metric: "visited_leads", period_kind: "month", anchor: null, enrollment_year: null },
    ]
    const rows = await asStaffInOneSnapshot(MANAGER.id, async (sql) => (await sql.query("select * from public.dashboard_counts($1::jsonb)", [JSON.stringify(asked)])).rows)
    expect(rows.map((row) => [row.request_index, row.error_code, row.error_message])).toEqual([
      [0, "22008", expect.any(String)],
      [1, null, null],
      [2, "P0001", "invalid"],
      [3, "P0001", "invalid"],
    ])
    expect(rows[1].metric_count).toEqual(expect.any(String))
  })

  test("map each answer through the service as getMetricCount does", async () => {
    const counts = await getMetricCounts(await signedIn(MANAGER), [
      { metric: "visited_leads", filters: { period: { kind: "all" }, enrollmentYear: 2031 } },
      { metric: "passed_interviews", filters: { period: { kind: "month", anchor: "2026-02-30" }, enrollmentYear: null } },
      { metric: "enrolled_students", filters: { period: { kind: "year", anchor: "2026-11-05" }, enrollmentYear: null } },
    ])
    expect(counts).toEqual([
      { ok: true, data: expect.any(Number) },
      { ok: false, error: "invalid" },
      { ok: true, data: expect.any(Number) },
    ])
    expect(await getMetricCounts(await signedIn(MANAGER), [])).toEqual([])
  })

  test("refuse every tile to deactivated staff and a visitor, and count nothing for a role that sees no school", async () => {
    const asked = [
      { metric: "visited_leads" as const, filters: { period: { kind: "all" as const }, enrollmentYear: null } },
      { metric: "failed_interviews" as const, filters: { period: { kind: "all" as const }, enrollmentYear: null } },
    ]
    for (const client of [await signedIn(DEACTIVATED), anonClient()]) {
      expect(await getMetricCounts(client, asked)).toEqual([
        { ok: false, error: "forbidden" },
        { ok: false, error: "forbidden" },
      ])
    }
    expect(await getMetricCounts(await signedIn(noSchool), asked)).toEqual([
      { ok: true, data: 0 },
      { ok: true, data: 0 },
    ])
  })

  test("reject null, non-array, and over-limit request batches on dashboard_counts", async () => {
    const tooMany = Array.from({ length: 51 }, () => ({
      metric: "visited_leads",
      period_kind: "all",
      anchor: null,
      enrollment_year: null,
    }))
    for (const payload of [null, "{}", JSON.stringify(tooMany)]) {
      await expect(
        asStaffInOneSnapshot(MANAGER.id, (sql) => sql.query("select * from public.dashboard_counts($1::jsonb)", [payload])),
      ).rejects.toThrow("invalid")
    }
    const overLimit = await getMetricCounts(
      await signedIn(MANAGER),
      Array.from({ length: 51 }, () => ({ metric: "visited_leads" as const, filters: { period: { kind: "all" as const }, enrollmentYear: null } })),
    )
    expect(overLimit).toHaveLength(51)
    expect(overLimit.every((each) => !each.ok && each.error === "invalid")).toBe(true)
  })
})
