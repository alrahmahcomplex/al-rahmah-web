import { randomInt, randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

const session = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }))

import { readEnrolmentEnds, saveEnrollmentTable } from "@/app/staff/enrollments/edit-actions"
import { readEnrollmentsFile } from "@/app/staff/enrollments/file-actions"
import { tanzaniaToday } from "@/lib/school-calendar"
import type { LeadCellChange } from "@/lib/services/lead-cells"
import type { DayOrBoarding, LeadClass } from "@/lib/services/leads"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, daysAgo, holder, open, streamYears } from "../support/streams"

// Editing the Enrollments table (#827): a Class or Day or boarding change
// that would end an enrolment is refused, and nothing of it is written. The
// SQL tests put their students on file in a transaction that is rolled back,
// in a claimed fee year (streams.ts AMOUNTS): Day is 1,100,000 to KG 2,
// 2,000,000 in STD 1 to 4, 2,100,000 in STD 5 to 7 and 2,800,000 in FORM 1 up;
// Boarding is 3,000,000, 3,000,000, 3,300,000 and 4,300,000. First instalment
// is 40%, Deposit 300,000.

const yearAndClasses = streamYears()

const EDITS = ["leads.view", "leads.edit", "payments.view"]
let EDITOR: FixtureStaff
let NO_MONEY: FixtureStaff
let PRIMARY: FixtureStaff
let VIEWER: FixtureStaff
let SECONDARY: FixtureStaff
let EVERY_CELL: FixtureStaff
let NO_EDIT: FixtureStaff
beforeAll(async () => {
  EDITOR = await createThrowawayStaff(EDITS)
  NO_MONEY = await createThrowawayStaff(["leads.view", "leads.edit"])
  PRIMARY = await createThrowawayStaff([...EDITS, "school.primary"])
  VIEWER = await createThrowawayStaff(["leads.view", "payments.view"])
  SECONDARY = await createThrowawayStaff([...EDITS, "school.secondary"])
  EVERY_CELL = await createThrowawayStaff([...EDITS, "leads.assign", "follow_ups.record"])
  NO_EDIT = await createThrowawayStaff(["leads.view", "leads.assign", "follow_ups.record"])
})

type Cell = { field: string; outcome: string; code?: string; reason?: string; now?: unknown }

async function system(sql: Client) {
  await asOwner(sql)
  await sql.query("select public.set_audit_actor('system')")
}

type On = { class: LeadClass; boarding?: DayOrBoarding; paid?: number; imported?: boolean }

/** A student who passed, as the database owner puts them on file, with one payment. */
async function student(sql: Client, year: number, { class: className, boarding = "Day", paid, imported = false }: On): Promise<string> {
  await system(sql)
  const contact = await sql.query<{ id: string }>("insert into public.guardian_contacts (full_name, phone, origin) values ('EDIT PARENT', $1, 'front_desk') returning id", [
    `+2557${randomInt(10_000_000, 99_999_999)}`,
  ])
  const batch = imported
    ? await sql.query<{ id: string }>(
        `insert into public.import_batches (kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count)
         values ('students', 'sample.xlsx', $1, 1, 1, 0, 0) returning id`,
        [MANAGER.id],
      )
    : null
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, gender, status, visit_date,
                               guardian_contact_id, custodian_relationship, import_batch_id, imported_as_enrolled)
     select free.number, $1, $2, $3, $4, 'Boy', 'Interviewed', $5, $6, 'Mother', $7, $7::uuid is not null
     from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
           where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0'))
           order by random() limit 1) free
     returning id`,
    [`EDIT ${randomUUID().slice(0, 6).toUpperCase()}`, className, year, boarding, daysAgo(60), contact.rows[0].id, batch?.rows[0].id ?? null],
  )
  const id = rows[0].id
  if (imported) {
    await sql.query("select set_config('app.lead_lifecycle_override', 'import', true)")
    await sql.query("update public.leads set status = 'Enrolled', enrolled_by_import = true where id = $1", [id])
    await sql.query("select set_config('app.lead_lifecycle_override', '', true)")
  }
  if (paid) await pay(sql, id, paid)
  return id
}

async function pay(sql: Client, lead: string, amount: number): Promise<string> {
  await system(sql)
  const { rows } = await sql.query<{ id: string }>(
    "insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by) values ($1, 'initial_deposit', $2, $3, $4) returning id",
    [lead, amount, daysAgo(9), ACCOUNTANT.id],
  )
  await sql.query("select public.recompute_lead_fee($1, 'payment')", [lead])
  return rows[0].id
}

/** The Academic-year start, 11 January of the year, has come, for the rest of this transaction. */
async function yearStarted(sql: Client, year: number, lead: string) {
  await system(sql)
  await sql.query("update public.fee_schedules set academic_year_start = make_date($1, 1, 11) where enrollment_year = $1", [year])
  await sql.query("select set_config('app.recompute_as_of', make_date($1, 1, 12)::text, true)", [year])
  await sql.query("select public.recompute_lead_fee($1, 'academic_year_start')", [lead])
}

async function asked<T>(sql: Client, who: { id: string }, query: string, values: unknown[]): Promise<T> {
  await asOwner(sql)
  await actAsStaff(sql, who.id)
  const { rows } = await sql.query<{ a: T }>(query, values)
  await asOwner(sql)
  return rows[0].a
}

const klass = (from: LeadClass, to: LeadClass): LeadCellChange => ({ field: "class_name", from, to })
const boarding = (from: DayOrBoarding, to: DayOrBoarding): LeadCellChange => ({ field: "day_or_boarding", from, to })
const toGirl: LeadCellChange = { field: "gender", from: "Boy", to: "Girl" }

const save = async (sql: Client, who: { id: string }, lead: string, ...changes: LeadCellChange[]) =>
  (await asked<{ cells: Cell[] }>(sql, who, "select public.save_enrollment_cells($1, $2) as a", [lead, JSON.stringify(changes)])).cells
const ends = (sql: Client, who: { id: string }, lead: string, className: string | null, dayOrBoarding: string | null) =>
  asked<string[]>(sql, who, "select public.enrollment_change_ends($1, $2, $3) as a", [lead, className, dayOrBoarding])
const refusalOf = async (sql: Client, work: () => Promise<unknown>) => {
  await sql.query("savepoint refusal")
  try {
    await work()
    return null
  } catch (error) {
    await sql.query("rollback to savepoint refusal")
    return (error as Error).message
  }
}

const saved = (field: string): Cell => ({ field, outcome: "saved" })
const blocked = (field: string): Cell => ({ field, outcome: "refused", code: "ends_enrolment" })

/** The student, the profile of the enrolment, and how many entries their history has. */
async function record(sql: Client, lead: string) {
  await system(sql)
  const { rows } = await sql.query(
    `select l.class_name::text, l.day_or_boarding::text, l.gender::text, l.status::text, to_jsonb(p) as profile,
            (select count(*)::integer from public.audit_log a where a.lead_id = l.id) as history
     from public.leads l left join public.lead_fee_profiles p on p.lead_id = l.id where l.id = $1`,
    [lead],
  )
  return rows[0] as { class_name: string; day_or_boarding: string; gender: string; status: string; profile: unknown; history: number }
}

/** Runs one student's test in a claimed year. */
const withYear = async (work: (sql: Client, year: number) => Promise<void>) => {
  const { year } = await yearAndClasses(0)
  await inRolledBackTransaction((sql) => work(sql, year))
}

describe("before the Academic-year start, a student paid in full", () => {
  test("can't move to a dearer class, and nothing is written", () =>
    withYear(async (sql, year) => {
      const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      const before = await record(sql, id)
      expect(before.status).toBe("Enrolled")
      expect(await ends(sql, EDITOR, id, "STD 5", null)).toEqual(["class_name"])
      expect(await save(sql, EDITOR, id, klass("STD 2", "STD 5"))).toEqual([blocked("class_name")])
      expect(await record(sql, id)).toEqual(before)
    }))

  test("moves to a cheaper class, and the row then has its new fee, status and stream", () =>
    withYear(async (sql, year) => {
      await system(sql)
      await actAsStaff(sql, MANAGER.id)
      await open(sql, year, "KG 2", "A", "Mixed", 10)
      const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      expect(await ends(sql, EDITOR, id, "KG 2", null)).toEqual([])
      expect(await save(sql, EDITOR, id, klass("STD 2", "KG 2"), toGirl)).toEqual([saved("class_name"), saved("gender")])
      await flushSeats(sql)
      const list = await asked<{ students: Record<string, unknown>[] }>(sql, EDITOR, "select public.year_enrollments($1) as a", [year])
      expect(list.students.find((row) => row.lead_id === id)).toMatchObject({
        class_name: "KG 2",
        gender: "Girl",
        status: "Enrolled",
        stream: "A",
        school_fee: 1_100_000,
        total_paid: 2_000_000,
        balance: -900_000,
      })
    }))

  test("can't move from Day to Boarding", () =>
    withYear(async (sql, year) => {
      const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      const before = await record(sql, id)
      expect(await ends(sql, EDITOR, id, null, "Boarding")).toEqual(["day_or_boarding"])
      // Gender beside it still saves.
      expect(await save(sql, EDITOR, id, boarding("Day", "Boarding"), toGirl)).toEqual([blocked("day_or_boarding"), saved("gender")])
      expect(await record(sql, id)).toMatchObject({ day_or_boarding: "Day", gender: "Girl", status: "Enrolled", profile: before.profile })
    }))
})

test("after the Academic-year start, a First instalment student can't fall under the line", () =>
  withYear(async (sql, year) => {
    // 40% of 2,000,000; STD 5 asks 840,000.
    const id = await student(sql, year, { class: "STD 2", paid: 800_000 })
    expect((await record(sql, id)).status).toBe("Interviewed")
    await yearStarted(sql, year, id)
    const before = await record(sql, id)
    expect(before.status).toBe("Enrolled")
    expect(await save(sql, EDITOR, id, klass("STD 2", "STD 5"))).toEqual([blocked("class_name")])
    expect(await record(sql, id)).toEqual(before)
    expect(await save(sql, EDITOR, id, klass("STD 2", "KG 2"))).toEqual([saved("class_name")])
    expect(await record(sql, id)).toMatchObject({ class_name: "KG 2", status: "Enrolled" })
  }))

test("an imported Enrolled student can move to any class, and to Boarding", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "STD 2", imported: true })
    expect(await ends(sql, EDITOR, id, "STD 5", "Boarding")).toEqual([])
    expect(await save(sql, EDITOR, id, klass("STD 2", "STD 5"), boarding("Day", "Boarding"))).toEqual([saved("class_name"), saved("day_or_boarding")])
    expect(await record(sql, id)).toMatchObject({ class_name: "STD 5", day_or_boarding: "Boarding", status: "Enrolled" })
  }))

describe("a Class and a Day or boarding change on one row", () => {
  test("are both refused when only the two together end the enrolment", () =>
    withYear(async (sql, year) => {
      // Enough for STD 5 Day and STD 2 Boarding, not for STD 5 Boarding.
      const id = await student(sql, year, { class: "STD 2", paid: 3_000_000 })
      const before = await record(sql, id)
      expect([await ends(sql, EDITOR, id, "STD 5", null), await ends(sql, EDITOR, id, null, "Boarding")]).toEqual([[], []])
      expect(await ends(sql, EDITOR, id, "STD 5", "Boarding")).toEqual(["class_name", "day_or_boarding"])
      expect(await save(sql, EDITOR, id, klass("STD 2", "STD 5"), boarding("Day", "Boarding"))).toEqual([blocked("class_name"), blocked("day_or_boarding")])
      expect(await record(sql, id)).toEqual(before)
    }))

  test("only the one that ends it by itself is refused, and the other saves", () =>
    withYear(async (sql, year) => {
      const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      expect(await ends(sql, EDITOR, id, "KG 2", "Boarding")).toEqual(["day_or_boarding"])
      expect(await save(sql, EDITOR, id, klass("STD 2", "KG 2"), boarding("Day", "Boarding"))).toEqual([saved("class_name"), blocked("day_or_boarding")])
      expect(await record(sql, id)).toMatchObject({ class_name: "KG 2", day_or_boarding: "Day", status: "Enrolled" })
    }))

  test("save as one when together they keep it, so the history never shows the enrolment ending", () =>
    withYear(async (sql, year) => {
      // Boarding alone (3,300,000) would end it; with KG 2 (3,000,000) it stays.
      const id = await student(sql, year, { class: "STD 5", paid: 3_000_000 })
      expect(await ends(sql, EDITOR, id, null, "Boarding")).toEqual(["day_or_boarding"])
      expect(await save(sql, EDITOR, id, boarding("Day", "Boarding"), toGirl, klass("STD 5", "KG 2"))).toEqual([saved("day_or_boarding"), saved("gender"), saved("class_name")])
      expect(await record(sql, id)).toMatchObject({ class_name: "KG 2", day_or_boarding: "Boarding", gender: "Girl", status: "Enrolled" })
      const { rows } = await sql.query("select 1 from public.audit_log where lead_id = $1 and table_name = 'leads' and old_values ->> 'status' = 'Enrolled'", [id])
      expect(rows).toEqual([])
    }))
})

test("a move to another school names the assignee it removes, saved alone or with Day or boarding", () =>
  withYear(async (sql, year) => {
    const move = async (...changes: LeadCellChange[]) => {
      // FORM 1 Boarding (4,300,000) alone would end it; STD 2 Boarding (3,000,000) keeps it.
      const id = await student(sql, year, { class: "FORM 1", paid: 3_000_000 })
      await sql.query("insert into public.applicant_assignees (lead_id, staff_id, assigned_by) values ($1, $2, $2)", [id, SECONDARY.id])
      return asked(sql, EDITOR, "select public.save_enrollment_cells($1, $2) as a", [id, JSON.stringify(changes)])
    }
    expect(await move(klass("FORM 1", "STD 2"))).toEqual({ cells: [saved("class_name")], assignee_cleared: SECONDARY.name })
    expect(await move(klass("FORM 1", "STD 2"), boarding("Day", "Boarding"))).toEqual({ cells: [saved("class_name"), saved("day_or_boarding")], assignee_cleared: SECONDARY.name })
    expect(await move(toGirl)).toEqual({ cells: [saved("gender")], assignee_cleared: null })
  }))

test("Assignee and Follow-up can't come through this save, whoever sends them", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
    const before = await record(sql, id)
    const assignee: LeadCellChange = { field: "assignee", from: null, to: EVERY_CELL.id }
    const followUp: LeadCellChange = { field: "follow_up_on", from: null, to: tanzaniaToday() }
    for (const change of [assignee, followUp]) {
      expect(await refusalOf(sql, () => save(sql, EVERY_CELL, id, change))).toBe("invalid")
      expect(await refusalOf(sql, () => save(sql, EVERY_CELL, id, toGirl, change))).toBe("invalid")
    }
    // save_lead_cells lets this person in for those two; this save doesn't.
    expect(await refusalOf(sql, () => save(sql, NO_EDIT, id, assignee))).toBe("not_permitted")
    expect(await refusalOf(sql, () => save(sql, NO_EDIT, id, toGirl))).toBe("not_permitted")
    expect(await record(sql, id)).toEqual(before)
  }))

test("a student who only holds a seat can change either", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "STD 2", paid: 800_000 })
    expect(await ends(sql, EDITOR, id, "STD 5", "Boarding")).toEqual([])
    expect(await save(sql, EDITOR, id, klass("STD 2", "STD 5"), boarding("Day", "Boarding"))).toEqual([saved("class_name"), saved("day_or_boarding")])
  }))

test("a payment corrected after the page asked is seen by the save", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "STD 2" })
    const payment = await pay(sql, id, 2_100_000)
    expect(await ends(sql, EDITOR, id, "STD 5", null)).toEqual([])
    await system(sql)
    await sql.query(
      `insert into public.payment_adjustments (payment_id, lead_id, reason, payment_type, amount, paid_on, recorded_by)
       values ($1, $2, 'Wrong amount', 'initial_deposit', 2000000, $3, $4)`,
      [payment, id, daysAgo(9), ACCOUNTANT.id],
    )
    await sql.query("select public.recompute_lead_fee($1, 'payment_adjustment')", [id])
    expect((await record(sql, id)).status).toBe("Enrolled")
    expect(await save(sql, EDITOR, id, klass("STD 2", "STD 5"))).toEqual([blocked("class_name")])
  }))

test("the same change saved from Interviews still ends the enrolment, as today", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
    const answer = await asked<{ cells: Cell[] }>(sql, EDITOR, "select public.save_lead_cells($1, null, $2) as a", [id, JSON.stringify([klass("STD 2", "STD 5")])])
    expect(answer.cells).toEqual([saved("class_name")])
    expect(await record(sql, id)).toMatchObject({ class_name: "STD 5", status: "Interviewed" })
  }))

test("someone without payments.view gets the block and never an amount", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
    expect(await ends(sql, NO_MONEY, id, "STD 5", null)).toEqual(["class_name"])
    // The whole answer, so no key could hold an amount unseen.
    expect(await asked(sql, NO_MONEY, "select public.save_enrollment_cells($1, $2) as a", [id, JSON.stringify([klass("STD 2", "STD 5")])])).toEqual({
      cells: [blocked("class_name")],
      assignee_cleared: null,
    })
  }))

test("a cell changed since, a closed application and a current student's class are refused as on Interviews", () =>
  withYear(async (sql, year) => {
    const stale = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
    // The Class is refused as changed since, so Boarding is judged by itself.
    expect(await save(sql, EDITOR, stale, klass("STD 1", "KG 2"), boarding("Day", "Boarding"))).toEqual([
      { field: "class_name", outcome: "refused", code: "stale", now: "STD 2" },
      blocked("day_or_boarding"),
    ])

    const closed = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
    await sql.query("update public.leads set closure = 'Archived', closure_reason = 'Duplicate record' where id = $1", [closed])
    expect(await ends(sql, EDITOR, closed, "STD 5", null)).toEqual([])
    expect(await save(sql, EDITOR, closed, klass("STD 2", "STD 5"))).toEqual([{ field: "class_name", outcome: "refused", code: "closed" }])

    const current = await addCurrentStudent(sql, year, "STD 2")
    await pay(sql, current, 3_000_000)
    expect((await record(sql, current)).status).toBe("Enrolled")
    expect(await save(sql, EDITOR, current, klass("STD 2", "STD 5"), boarding("Day", "Boarding"))).toEqual([
      { field: "class_name", outcome: "refused", code: "not_permitted" },
      saved("day_or_boarding"),
    ])
  }))

test("a student in a class out of sight, and staff without leads.edit, are refused", () =>
  withYear(async (sql, year) => {
    const id = await student(sql, year, { class: "FORM 1", paid: 2_800_000 })
    const before = await record(sql, id)
    for (const [who, why] of [
      [PRIMARY, "no_access"],
      [VIEWER, "not_permitted"],
    ] as const) {
      expect(await refusalOf(sql, () => save(sql, who, id, klass("FORM 1", "STD 2")))).toBe(why)
      expect(await refusalOf(sql, () => ends(sql, who, id, "STD 2", null))).toBe(why)
    }
    expect(await refusalOf(sql, () => save(sql, EDITOR, id, { field: "result", from: null, to: "Passed" }))).toBe("invalid")
    expect(await record(sql, id)).toEqual(before)
  }))

type Ask = { lead_id: string; class_name: string; day_or_boarding: string }
const manyEnd = (sql: Client, who: { id: string }, asks: unknown) => asked<(string[] | null)[]>(sql, who, "select public.enrollment_changes_end($1) as a", [JSON.stringify(asks)])
const ask = (lead_id: string, class_name: string, day_or_boarding = "Day"): Ask => ({ lead_id, class_name, day_or_boarding })

describe("many students asked about in one call (#828)", () => {
  test("each gets the answer it gets alone, in the order asked, and nothing is written", () =>
    withYear(async (sql, year) => {
      const paid = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      const both = await student(sql, year, { class: "STD 2", paid: 3_000_000 })
      const holds = await student(sql, year, { class: "STD 2", paid: 800_000 })
      const before = [await record(sql, paid), await record(sql, both), await record(sql, holds)]
      const asks = [ask(paid, "STD 5"), ask(both, "STD 5", "Boarding"), ask(holds, "STD 5"), ask(paid, "KG 2"), ask(both, "STD 5"), ask(paid, "KG 2", "Boarding")]
      // Someone without payments.view gets the same, and the whole answer holds no amount.
      for (const who of [EDITOR, NO_MONEY]) expect(await manyEnd(sql, who, asks)).toEqual([["class_name"], ["class_name", "day_or_boarding"], [], [], [], ["day_or_boarding"]])
      for (const each of asks) expect(await manyEnd(sql, EDITOR, [each])).toEqual([await ends(sql, EDITOR, each.lead_id, each.class_name, each.day_or_boarding)])
      expect([await record(sql, paid), await record(sql, both), await record(sql, holds)]).toEqual(before)
    }))

  test("a student in a school out of sight reads as one who doesn't exist, and the others are answered", () =>
    withYear(async (sql, year) => {
      const seen = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      const hidden = await student(sql, year, { class: "FORM 1", paid: 2_800_000 })
      expect(await manyEnd(sql, PRIMARY, [ask(hidden, "STD 2"), ask(randomUUID(), "STD 2"), ask(seen, "STD 5")])).toEqual([null, null, ["class_name"]])
    }))

  test("staff without leads.edit are refused, and so is a list that can't be read", () =>
    withYear(async (sql, year) => {
      const id = await student(sql, year, { class: "STD 2", paid: 2_000_000 })
      expect(await refusalOf(sql, () => manyEnd(sql, VIEWER, [ask(id, "STD 5")]))).toBe("not_permitted")
      for (const bad of [[], {}, Array.from({ length: 101 }, () => ask(id, "STD 5")), [ask(id, "STD 9")]]) expect(await refusalOf(sql, () => manyEnd(sql, EDITOR, bad))).toBe("invalid")
    }))
})

describe("the page's actions, on real sessions", () => {
  let year: number
  let id: string
  beforeAll(async () => {
    const claimed = await yearAndClasses(1, ["STD 1", "STD 2", "STD 3"])
    year = claimed.year
    id = await holder(year, claimed.classes[0], "Boy", 1, { payment: { type: "full_payment", amount: 2_000_000 } })
  })
  const signInAs = async (who: FixtureStaff) => {
    session.client = (await signedIn(who)) satisfies SupabaseClient
  }
  const row = (...changes: LeadCellChange[]) => [{ rowId: id, leadId: id, interviewId: null, changes }]
  const now = () => inRolledBackTransaction(async (sql) => (await sql.query("select class_name::text as name, status::text from public.leads where id = $1", [id])).rows[0] as { name: LeadClass; status: string })

  test("say which cell ends the enrolment, and the save refuses it", async () => {
    const { name, status } = await now()
    expect(status).toBe("Enrolled")
    await signInAs(NO_MONEY)
    expect(await readEnrolmentEnds([{ leadId: id, className: "STD 5", dayOrBoarding: "Day" }, { leadId: id, className: "KG 2", dayOrBoarding: "Day" }])).toEqual([["class"], []])
    expect(await saveEnrollmentTable(row(klass(name, "STD 5")))).toEqual({ ok: true, rows: [{ rowId: id, status: "done", cells: [blocked("class_name")], assigneeCleared: null }] })
    expect(await now()).toEqual({ name, status })
  })

  test("hold no family's lock once it is judged, so a payment never waits for the rest of a file", () =>
    inRolledBackTransaction(async (sql) => {
      const held = async () => (await sql.query("select count(*)::integer as n from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'")).rows[0].n as number
      expect(await manyEnd(sql, EDITOR, [ask(id, "STD 5")])).toEqual([["class_name"]])
      expect(await held()).toBe(0)
      // One student asked about alone keeps it to the end of the transaction, so the count above would show it.
      await ends(sql, EDITOR, id, "STD 5", null)
      expect(await held()).toBeGreaterThan(0)
    }))

  test("answer a file's hundreds, each in its place", async () => {
    await signInAs(EDITOR)
    const asks = Array.from({ length: 230 }, (_, n) => ({ leadId: n === 150 ? id : randomUUID(), className: "STD 5" as const, dayOrBoarding: "Day" as const }))
    const answers = await readEnrolmentEnds(asks)
    expect(answers).toHaveLength(230)
    expect(answers!.flatMap((cells, n) => (cells ? [[n, cells]] : []))).toEqual([[150, ["class"]]])
  })

  test("read an imported file only for staff who hold leads.edit", async () => {
    const form = (file: File) => {
      const data = new FormData()
      data.set("file", file)
      return data
    }
    const file = () => new File(["Admission Number,Class\r\nADMSN-00001,STD 5\r\n"], "changes.csv")
    await signInAs(VIEWER)
    const opened = vi.spyOn(File.prototype, "arrayBuffer")
    expect(await readEnrollmentsFile(form(file()))).toEqual({ ok: false, message: "Your role can’t see students." })
    expect(opened).not.toHaveBeenCalled()
    await signInAs(EDITOR)
    expect(await readEnrollmentsFile(form(file()))).toMatchObject({ ok: true, rows: [{ sheetRow: 2, cells: { admission: "ADMSN-00001", class: "STD 5", gender: "" } }] })
    expect(opened).toHaveBeenCalledOnce()
    opened.mockRestore()
    expect(await readEnrollmentsFile(form(new File([new Uint8Array(750 * 1024 + 1)], "big.csv")))).toMatchObject({ ok: false, message: expect.stringContaining("larger than 750 KB") })
  })

  test("answer nothing to staff without leads.edit or of another school, nor to a cell of another table", async () => {
    const { name } = await now()
    await signInAs(VIEWER)
    expect(await readEnrolmentEnds([{ leadId: id, className: "STD 5", dayOrBoarding: "Day" }])).toBeNull()
    expect(await saveEnrollmentTable(row(klass(name, "KG 2")))).toEqual({ ok: false, reason: "forbidden" })
    await signInAs(await createThrowawayStaff([...EDITS, "school.secondary"]))
    expect(await readEnrolmentEnds([{ leadId: id, className: "STD 5", dayOrBoarding: "Day" }])).toEqual([null])
    expect(await saveEnrollmentTable(row(klass(name, "FORM 1")))).toEqual({ ok: true, rows: [{ rowId: id, status: "refused", reason: "no_access" }] })
    await signInAs(EDITOR)
    expect(await saveEnrollmentTable(row({ field: "result", from: null, to: "Passed" }))).toEqual({ ok: false, reason: "not_read" })
    await signInAs(EVERY_CELL)
    expect(await saveEnrollmentTable(row({ field: "assignee", from: null, to: EVERY_CELL.id }))).toEqual({ ok: false, reason: "not_read" })
    expect(await saveEnrollmentTable(row({ field: "follow_up_on", from: null, to: tanzaniaToday() }))).toEqual({ ok: false, reason: "not_read" })
    expect((await now()).name).toBe(name)
  })
})
