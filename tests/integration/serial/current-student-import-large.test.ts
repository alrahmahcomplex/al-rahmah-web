import { randomUUID } from "node:crypto"

import { beforeAll, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../../support/db"
import type { FixtureStaff } from "../../support/fixtures"
import { named, open, streamYears } from "../../support/streams"

// A whole school's list in one import (#581, slice B1b): the most rows a
// file may hold, checked and confirmed in one transaction that is rolled
// back, each call under the statement timeout the API gives a signed-in
// session. It holds a thousand leads and their Admission Numbers open, which
// block any lead another file creates that draws one of them (#438), so it
// lives in the integration-serial project, which runs alone
// (vitest.config.ts). Every name is made up.

const yearAndClasses = streamYears()
const ROWS = 1000

let HEAD: FixtureStaff
beforeAll(async () => {
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
})

test(`an import of ${ROWS} rows saves every student once, with a number of their own, seats them, and fits the API's statement timeout`, async () => {
  // STD 2 to STD 6 move up into these five classes.
  const { year, classes } = await yearAndClasses(5, ["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
  expect(classes).toEqual(["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
  const from = ["STD 2", "STD 3", "STD 4", "STD 5", "STD 6"]
  const run = randomUUID().slice(0, 6).toUpperCase()
  const phoneBase = 10_000_000 + (Number.parseInt(run, 16) % 80_000_000)
  const rows = Array.from({ length: ROWS }, (_, i) => ({
    sheet_row: i + 2,
    class: from[i % 5],
    stream: i % 2 === 0 ? "A" : "B",
    first_name: `Mwanafunzi${i}`,
    middle_name: "Wa",
    last_name: `Shule${run}`,
    gender: i % 3 === 0 ? "Girl" : "Boy",
    day_or_boarding: i % 7 === 0 ? "Boarding" : "",
    // One row in three names a parent; pairs of rows share one.
    parent_name: i % 6 < 2 ? `Mzazi Namba ${Math.floor(i / 6)}` : null,
    parent_phone: i % 6 < 2 ? `07${String(phoneBase + Math.floor(i / 6)).padStart(8, "0")}` : null,
  }))

  const timing = await inRolledBackTransaction(async (sql) => {
    await named(sql)
    // Each class: four streams of 40 seats (a stream holds at most 50, #590),
    // for 200 students: 160 sit, 40 wait.
    for (const c of classes) {
      for (const label of ["A", "B", "C", "D"]) await open(sql, year, c, label, "Mixed", 40)
    }
    await sql.query("reset role")
    const timeout = (
      await sql.query<{ setting: string }>(
        "select split_part(c, '=', 2) as setting from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticated' and c like 'statement_timeout=%'",
      )
    ).rows[0].setting
    await actAsStaff(sql, HEAD.id)
    await sql.query(`set local statement_timeout = '${timeout}'`)

    const checking = performance.now()
    const checked = (await sql.query<{ c: { rows: { sheet_row: number; verdict: { verdict: string } }[]; classes: { seated: number; waiting: number }[] } }>(
      "select public.check_current_student_import($1, $2::jsonb) as c",
      [year, JSON.stringify(rows)],
    )).rows[0].c
    const checkMs = Math.round(performance.now() - checking)
    expect(checked.rows.filter((r) => r.verdict.verdict === "create")).toHaveLength(ROWS)
    expect(checked.classes.map((c) => [c.seated, c.waiting])).toEqual(Array.from({ length: 5 }, () => [160, 40]))

    const expected = new Map(checked.rows.map((r) => [r.sheet_row, r.verdict]))
    const confirming = performance.now()
    const confirmed = (await sql.query<{ c: { outcome: string; batch_id: string; created: number; seated: number; waiting: number } }>(
      "select public.confirm_current_student_import($1, 'school list.xlsx', $2, $3::jsonb) as c",
      [year, ROWS, JSON.stringify(rows.map((r) => ({ ...r, expected: expected.get(r.sheet_row) })))],
    )).rows[0].c
    const confirmMs = Math.round(performance.now() - confirming)
    expect(confirmed).toMatchObject({ outcome: "imported", created: ROWS, seated: 800, waiting: 200 })

    // The same file again has nothing to create.
    const again = (await sql.query<{ c: { rows: { verdict: { verdict: string } }[] } }>("select public.check_current_student_import($1, $2::jsonb) as c", [year, JSON.stringify(rows)])).rows[0].c
    expect(again.rows.every((r) => r.verdict.verdict === "present")).toBe(true)

    await sql.query("reset role")
    const made = await sql.query<{ numbers: number; students: number; contacts: number }>(
      `select count(distinct l.admission_number)::int as numbers,
              count(*)::int as students,
              count(distinct l.guardian_contact_id)::int as contacts
       from public.leads l
       where l.import_batch_id = $1`,
      [confirmed.batch_id],
    )
    expect(made.rows[0]).toEqual({ numbers: ROWS, students: ROWS, contacts: Math.ceil(ROWS / 6) })

    // The whole import taken back, its desks freed, within the same limit.
    await actAsStaff(sql, HEAD.id)
    const withdrawing = performance.now()
    const withdrawn = (await sql.query<{ w: { withdrawn: number; kept: number } }>("select public.withdraw_current_student_import($1) as w", [confirmed.batch_id])).rows[0].w
    const withdrawMs = Math.round(performance.now() - withdrawing)
    expect(withdrawn).toEqual({ withdrawn: ROWS, kept: 0 })
    await sql.query("reset role")
    expect((await sql.query("select 1 from public.seat_placements p join public.leads l on l.id = p.lead_id where l.import_batch_id = $1 and p.stream_id is not null", [confirmed.batch_id])).rowCount).toBe(0)
    return { checkMs, confirmMs, withdrawMs, timeout }
  })

  // Printed for the PR's timing report; vitest hides console output here.
  process.stdout.write(`current-student import, ${ROWS} rows: check ${timing.checkMs} ms, confirm ${timing.confirmMs} ms, withdraw ${timing.withdrawMs} ms (statement timeout ${timing.timeout})\n`)
  expect(timing.timeout).toMatch(/^\d+s$/)
  expect(timing.checkMs).toBeLessThan(parseInt(timing.timeout, 10) * 1000)
  expect(timing.confirmMs).toBeLessThan(parseInt(timing.timeout, 10) * 1000)
  expect(timing.withdrawMs).toBeLessThan(parseInt(timing.timeout, 10) * 1000)
}, 180_000)
