import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  checkCurrentStudentImport,
  confirmCurrentStudentImport,
  getCurrentStudentImportNumbers,
  withdrawCurrentStudentImport,
  type CurrentStudentFileRow,
} from "@/lib/services/current-student-import"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { NO_SCHEDULE_YEAR } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, holder, named, open, placements, refusal, streamYears, thisYear, today } from "../support/streams"

// The import of current students (#581, slice B1b): check, confirm,
// withdraw and the numbers list. The rows are what the import screen will
// send (slice B2): text as the file holds it. Every name is made up. Most
// tests run in a transaction that is rolled back; the ones that commit an
// import withdraw it again.

const yearAndClasses = streamYears()

let HEAD: FixtureStaff
let NOT_HEAD: FixtureStaff
beforeAll(async () => {
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
  // Everything else that imports, edits or sets up a year.
  NOT_HEAD = await createThrowawayStaff(["leads.view", "leads.create", "leads.edit", "leads.import", "leads.export", "academic_years.manage", "payments.view"])
})

type DbRow = {
  sheet_row: number
  class: string
  stream: string | null
  first_name: string | null
  middle_name: string | null
  last_name: string | null
  gender: string | null
  day_or_boarding: string | null
  parent_name: string | null
  parent_phone: string | null
}
type Verdict = { verdict: string; field?: string; class_name?: string; label?: string | null; family_row?: number | null; family?: { contact_id: string } | null; lead?: { id: string; status: string } }
type Check = { enrollment_year: number; rows: { sheet_row: number; verdict: Verdict }[]; classes: { class_name: string; students: number; has_streams: boolean; seated: number; waiting: number }[] }
type Confirmed = { outcome: string; batch_id?: string; created?: number; present?: number; leaves?: number; refused?: number; seated?: number; waiting?: number; rows?: { sheet_row: number; verdict: Verdict }[] }

// A name no other test holds: the identity of a row is its class, stream and name.
const unique = () => `X${randomUUID().slice(0, 8).toUpperCase()}`
const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

function row(sheetRow: number, className: string, over: Partial<DbRow> = {}): DbRow {
  return {
    sheet_row: sheetRow,
    class: className,
    stream: null,
    first_name: "Mwanafunzi",
    middle_name: "Wa",
    last_name: unique(),
    gender: "Boy",
    day_or_boarding: null,
    parent_name: null,
    parent_phone: null,
    ...over,
  }
}

async function as(sql: Client, staff: { id: string }) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
}

async function check(sql: Client, year: number, rows: DbRow[], staff: { id: string } = HEAD): Promise<Check> {
  await as(sql, staff)
  try {
    return (await sql.query<{ c: Check }>("select public.check_current_student_import($1, $2::jsonb) as c", [year, JSON.stringify(rows)])).rows[0].c
  } finally {
    await asOwner(sql)
  }
}

/** Confirms `rows` with the verdicts `checked` gave them. */
async function confirm(sql: Client, year: number, rows: DbRow[], checked: Check, staff: { id: string } = HEAD): Promise<Confirmed> {
  const expected = new Map(checked.rows.map((r) => [r.sheet_row, r.verdict]))
  await as(sql, staff)
  try {
    const sent = rows.map((r) => ({ ...r, expected: expected.get(r.sheet_row) }))
    return (await sql.query<{ c: Confirmed }>("select public.confirm_current_student_import($1, 'current students.xlsx', $2, $3::jsonb) as c", [year, rows.length, JSON.stringify(sent)])).rows[0].c
  } finally {
    await asOwner(sql)
  }
}

async function checkAndConfirm(sql: Client, year: number, rows: DbRow[]) {
  const checked = await check(sql, year, rows)
  return { checked, confirmed: await confirm(sql, year, rows, checked) }
}

const verdictOf = (checked: Check, sheetRow: number) => checked.rows.find((r) => r.sheet_row === sheetRow)?.verdict

async function refused(sql: Client, staff: { id: string }, query: string, params: unknown[]): Promise<string> {
  await as(sql, staff)
  try {
    return await refusal(sql, query, params)
  } finally {
    await asOwner(sql)
  }
}

type Imported = {
  id: string
  admission_number: string
  student_name: string
  class_name: string
  status: string
  gender: string | null
  day_or_boarding: string
  moved_up_from_class: string
  moved_up_from_label: string | null
  guardian_contact_id: string | null
  custodian_relationship: string | null
  visit_date: string | null
  father_full_name: string | null
  current_student_withdrawn: boolean
  declined_explanation: string | null
}

async function imported(sql: Client, batchId: string): Promise<Imported[]> {
  const { rows } = await sql.query<Imported>(
    `select l.id, l.admission_number, l.student_name, l.class_name::text, l.status::text, l.gender::text, l.day_or_boarding::text,
            l.moved_up_from_class::text, l.moved_up_from_label, l.guardian_contact_id, l.custodian_relationship::text,
            l.visit_date::text, l.father_full_name, l.current_student_withdrawn, l.declined_explanation
     from public.leads l where l.import_batch_id = $1 and l.current_student order by l.student_name`,
    [batchId],
  )
  return rows
}

describe("who may import", () => {
  test("every import call needs current_students.manage, whatever else the role holds", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const rows = [row(2, "STD 2")]
      const { confirmed } = await checkAndConfirm(sql, year, rows)
      expect(confirmed.outcome).toBe("imported")
      const sent = JSON.stringify(rows)
      for (const staff of [NOT_HEAD, MANAGER, ACCOUNTANT]) {
        expect(await refused(sql, staff, "select public.check_current_student_import($1, $2::jsonb)", [year, sent])).toBe("not_permitted")
        expect(await refused(sql, staff, "select public.confirm_current_student_import($1, 'f.csv', 1, $2::jsonb)", [year, sent])).toBe("not_permitted")
        expect(await refused(sql, staff, "select public.withdraw_current_student_import($1)", [confirmed.batch_id])).toBe("not_permitted")
        expect(await refused(sql, staff, "select public.current_student_import_numbers($1)", [confirmed.batch_id])).toBe("not_permitted")
      }
      expect(c).toBeDefined()
    })
  })

  test("the year must be the Current admission year or later, with a Fee schedule", async () => {
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const sent = JSON.stringify([row(2, "STD 2")])
      expect(await refused(sql, HEAD, "select public.check_current_student_import($1, $2::jsonb)", [thisYear - 1, sent])).toBe("invalid")
      expect(await refused(sql, HEAD, "select public.confirm_current_student_import($1, 'f.csv', 1, $2::jsonb)", [thisYear - 1, sent])).toBe("invalid")
      expect(await refused(sql, HEAD, "select public.check_current_student_import($1, $2::jsonb)", [NO_SCHEDULE_YEAR, sent])).toBe("no_schedule")
      expect(await refused(sql, HEAD, "select public.confirm_current_student_import($1, 'f.csv', 1, $2::jsonb)", [NO_SCHEDULE_YEAR, sent])).toBe("no_schedule")
    })
  })
})

describe("reading the rows", () => {
  test("every class moves up one, FORM 4 leaves, and each bad value refuses its row with the field", async () => {
    const { year } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const twin = unique()
      const rows = [
        row(2, "DAY CARE"),
        row(3, "  kg 2 ", { stream: " b " }),
        row(4, "STD 7"),
        row(5, "FORM 3"),
        // FORM 4 leaves, whatever else the row holds.
        row(6, "FORM 4", { first_name: null, gender: "?" }),
        row(7, "STD 9"),
        row(8, "STD 3", { stream: "A stream label far too long" }),
        row(9, "STD 3", { first_name: "  " }),
        row(10, "STD 3", { last_name: null }),
        row(11, "STD 3", { middle_name: "." }),
        row(12, "STD 3", { gender: "child" }),
        row(13, "STD 3", { day_or_boarding: "weekly" }),
        row(14, "STD 3", { parent_phone: phone() }),
        row(15, "STD 3", { parent_name: "Mzazi Mfano" }),
        row(16, "STD 3", { parent_name: "Mzazi Mfano", parent_phone: "12345" }),
        // The same class, stream and name twice: one student, so neither is taken.
        row(17, "STD 4", { stream: "A", last_name: twin }),
        row(18, "std 4", { stream: "a", last_name: twin.toLowerCase() }),
        // Namesakes in two streams are two students.
        row(19, "STD 5", { stream: "A", last_name: twin }),
        row(20, "STD 5", { stream: "B", last_name: twin }),
        // No middle name is a name of two parts.
        row(21, "STD 6", { middle_name: null, gender: " GIRL ", day_or_boarding: "boarding" }),
      ]
      const checked = await check(sql, year, rows)
      const verdicts = Object.fromEntries(checked.rows.map((r) => [r.sheet_row, r.verdict.verdict === "create" ? `create ${r.verdict.class_name} ${r.verdict.label ?? "-"}` : r.verdict.verdict === "refused" ? `refused ${r.verdict.field}` : r.verdict.verdict]))
      expect(verdicts).toEqual({
        2: "create KG 1 -",
        3: "create STD 1 b",
        4: "create FORM 1 -",
        5: "create FORM 4 -",
        6: "leaves",
        7: "refused class",
        8: "refused stream",
        9: "refused first_name",
        10: "refused last_name",
        11: "refused middle_name",
        12: "refused gender",
        13: "refused day_or_boarding",
        14: "refused parent_name",
        15: "refused parent_phone",
        16: "refused parent_phone",
        17: "refused duplicate",
        18: "refused duplicate",
        19: "create STD 6 A",
        20: "create STD 6 B",
        21: "create STD 7 -",
      })
      // Nothing was saved by the check.
      expect((await sql.query("select 1 from public.leads where current_student and enrollment_year = $1 and student_name like $2", [year, `%${twin}`])).rowCount).toBe(0)

      const confirmed = await confirm(sql, year, rows, checked)
      expect(confirmed).toMatchObject({ outcome: "imported", created: 7, leaves: 1, refused: 12, present: 0 })
      const made = await imported(sql, confirmed.batch_id as string)
      expect(made).toHaveLength(7)
      // Stored in capitals, as an Interviewed lead with no visit, no custodian and no father's name.
      const girl = made.find((m) => m.class_name === "STD 7")
      expect(girl).toMatchObject({ student_name: `MWANAFUNZI ${rows[19].last_name}`, gender: "Girl", day_or_boarding: "Boarding", moved_up_from_class: "STD 6", status: "Interviewed", visit_date: null, guardian_contact_id: null, father_full_name: null })
      const moved = made.find((m) => m.class_name === "STD 1")
      expect(moved).toMatchObject({ student_name: `MWANAFUNZI WA ${rows[1].last_name}`, moved_up_from_class: "KG 2", moved_up_from_label: "b", day_or_boarding: "Day", gender: "Boy" })
      // Every one a new Admission Number of their own.
      expect(new Set(made.map((m) => m.admission_number)).size).toBe(7)
      for (const m of made) expect(m.admission_number).toMatch(/^ADMSN-\d{5}$/)
    })
  })

  test("a parent's name and number give the student a custodian: one for the rows that share the number, waiting on staff when a Family on file has it", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c)
    const known = (await asSystem((sql) => sql.query<{ id: string; phone: string }>("select g.id, g.phone from public.leads l join public.guardian_contacts g on g.id = l.guardian_contact_id where l.id = $1", [applicant]))).rows[0]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const shared = phone()
      const rows = [
        row(2, "STD 2", { parent_name: "mzazi wa kwanza", parent_phone: shared }),
        row(3, "STD 4", { parent_name: "Jina Jingine", parent_phone: shared }),
        row(4, "STD 5", { parent_name: "Mzazi Anayejulikana", parent_phone: known.phone }),
        row(5, "STD 6"),
      ]
      const { checked, confirmed } = await checkAndConfirm(sql, year, rows)
      expect(verdictOf(checked, 2)).toMatchObject({ verdict: "create", family: null, family_row: null })
      expect(verdictOf(checked, 3)).toMatchObject({ verdict: "create", family_row: 2 })
      expect(verdictOf(checked, 4)).toMatchObject({ verdict: "create", family: { contact_id: known.id } })
      expect(confirmed.outcome).toBe("imported")

      const made = await imported(sql, confirmed.batch_id as string)
      const byClass = Object.fromEntries(made.map((m) => [m.class_name, m]))
      expect(byClass["STD 3"].guardian_contact_id).not.toBeNull()
      expect(byClass["STD 5"].guardian_contact_id).toBe(byClass["STD 3"].guardian_contact_id)
      expect(byClass["STD 7"].guardian_contact_id).toBeNull()
      // The file gives no relationship.
      expect(made.map((m) => m.custodian_relationship)).toEqual([null, null, null, null])
      const contacts = await sql.query<{ id: string; full_name: string; phone: string; pending_family_match_id: string | null }>(
        "select id, full_name, phone, pending_family_match_id from public.guardian_contacts where id = any ($1)",
        [[byClass["STD 3"].guardian_contact_id, byClass["STD 6"].guardian_contact_id]],
      )
      const first = contacts.rows.find((g) => g.id === byClass["STD 3"].guardian_contact_id)
      const matched = contacts.rows.find((g) => g.id === byClass["STD 6"].guardian_contact_id)
      // The first row's name, in capitals.
      expect(first).toMatchObject({ full_name: "MZAZI WA KWANZA", pending_family_match_id: null })
      expect(first?.phone).toMatch(/^\+255\d{9}$/)
      // A new contact that waits for staff to confirm the Family, as a form's does.
      expect(matched).toMatchObject({ phone: known.phone, pending_family_match_id: known.id })
      expect(matched?.id).not.toBe(known.id)
    })
  })
})

describe("confirming", () => {
  test("the students take their desks in the same commit, by their old label, and the answer counts the desks they really got", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["STD 3", "STD 4", "STD 5", "STD 6"])
    const from = { "STD 3": "STD 2", "STD 4": "STD 3", "STD 5": "STD 4", "STD 6": "STD 5" }[c] as string
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      await open(sql, year, c, "B", "Mixed", 1)
      const rows = [row(2, from, { stream: "B" }), row(3, from, { stream: "B" }), row(4, from, { stream: "B" }), row(5, "FORM 4")]
      const checked = await check(sql, year, rows)
      expect(checked.classes).toEqual([{ class_name: c, students: 3, has_streams: true, seated: 2, waiting: 1 }])
      const confirmed = await confirm(sql, year, rows, checked)
      expect(confirmed).toMatchObject({ outcome: "imported", created: 3, leaves: 1, seated: 2, waiting: 1 })

      const made = await imported(sql, confirmed.batch_id as string)
      const seats = await placements(sql, made.map((m) => m.id))
      expect(Object.values(seats).sort()).toEqual(["A", "B", null].sort())
      const waiting = await sql.query("select 1 from public.seat_placements where lead_id = any ($1) and stream_id is null and waiting_class is not null", [made.map((m) => m.id)])
      expect(waiting.rowCount).toBe(1)
      // Nothing is left for the commit's own sync.
      expect((await sql.query("select 1 from public.seat_sync_queue where lead_id = any ($1) and not retry", [made.map((m) => m.id)])).rowCount).toBe(0)

      // A class with no streams: nobody is placed and nobody waits.
      const bare = [row(2, "FORM 2"), row(3, "FORM 2")]
      const second = await checkAndConfirm(sql, year, bare)
      expect(second.checked.classes).toEqual([{ class_name: "FORM 3", students: 2, has_streams: false, seated: 0, waiting: 0 }])
      expect(second.confirmed).toMatchObject({ created: 2, seated: 0, waiting: 0 })
    })
  })

  test("the same file twice creates nothing the second time; a corrected file adds only its new rows; a removed student is not created again", async () => {
    const { year } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const rows = [row(2, "STD 2", { stream: "A" }), row(3, "STD 2", { stream: "A" })]
      const { checked, confirmed } = await checkAndConfirm(sql, year, rows)
      expect(confirmed.created).toBe(2)
      const [first] = await imported(sql, confirmed.batch_id as string)

      // Sent again as the head saw it: the verdicts changed, and nothing is written.
      const again = await confirm(sql, year, rows, checked)
      expect(again.outcome).toBe("changed")
      expect(again.rows?.map((r) => r.verdict.verdict)).toEqual(["present", "present"])
      // Checked again, it has nothing to create.
      const recheck = await check(sql, year, rows)
      expect(recheck.rows.map((r) => r.verdict.verdict)).toEqual(["present", "present"])
      await as(sql, HEAD)
      expect(await refusal(sql, "select public.confirm_current_student_import($1, 'f.csv', 2, $2::jsonb)", [year, JSON.stringify(rows.map((r, i) => ({ ...r, expected: recheck.rows[i].verdict })))])).toBe("nothing_to_import")
      await asOwner(sql)

      // Capitals and spacing aside, the same student.
      const respelled = { ...rows[0], class: " std 2", stream: "a", last_name: ` ${String(rows[0].last_name).toLowerCase()} ` }
      // A removed student stays on file: the same file does not bring them back.
      await as(sql, HEAD)
      await sql.query("select public.remove_current_student($1)", [first.id])
      await asOwner(sql)
      const corrected = [respelled, rows[1], row(4, "STD 2", { stream: "A" })]
      const third = await checkAndConfirm(sql, year, corrected)
      expect(third.checked.rows.map((r) => r.verdict.verdict)).toEqual(["present", "present", "create"])
      expect(third.confirmed).toMatchObject({ outcome: "imported", created: 1, present: 2 })
      expect((await sql.query("select count(*)::int as n from public.leads where current_student and enrollment_year = $1 and moved_up_from_class = 'STD 2' and imported_name_key = any ($2)", [year, rows.map((r) => `mwanafunzi wa ${String(r.last_name).toLowerCase()}`)])).rows[0].n).toBe(2)

    })
  })
})

describe("withdrawing an import", () => {
  test("declines everyone who has not paid, keeps who has, frees the desks, and lets a corrected file import again", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["STD 3", "STD 4", "STD 5", "STD 6"])
    const from = { "STD 3": "STD 2", "STD 4": "STD 3", "STD 5": "STD 4", "STD 6": "STD 5" }[c] as string
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 3)
      const rows = [row(2, from), row(3, from), row(4, from)]
      const { confirmed } = await checkAndConfirm(sql, year, rows)
      const batch = confirmed.batch_id as string
      const [paid, removed, plain] = await imported(sql, batch)

      await as(sql, ACCOUNTANT)
      await sql.query("select public.record_school_fee_payment($1, 'initial_deposit', 300000, $2, $3)", [paid.id, today, randomUUID()])
      await as(sql, HEAD)
      await sql.query("select public.remove_current_student($1)", [removed.id])

      const numbers = (await sql.query<{ n: { lead_id: string; from_class: string; class_name: string; stream_label: string | null; seated: boolean; admission_number: string; student_name: string }[] }>("select public.current_student_import_numbers($1) as n", [batch])).rows[0].n
      expect(numbers).toHaveLength(3)
      expect(numbers.find((n) => n.lead_id === plain.id)).toMatchObject({ from_class: from, class_name: c, stream_label: "A", seated: true, admission_number: plain.admission_number, student_name: plain.student_name })

      const answer = (await sql.query<{ w: { withdrawn: number; kept: number } }>("select public.withdraw_current_student_import($1) as w", [batch])).rows[0].w
      expect(answer).toEqual({ withdrawn: 2, kept: 1 })
      await flushSeats(sql)
      const after = Object.fromEntries((await imported(sql, batch)).map((m) => [m.id, m]))
      expect(after[paid.id]).toMatchObject({ status: "Interviewed", current_student_withdrawn: false })
      expect(after[plain.id]).toMatchObject({ status: "Declined", current_student_withdrawn: true, declined_explanation: "Import withdrawn" })
      // Removed before the withdrawal: still "Left the school", and no longer counted.
      expect(after[removed.id]).toMatchObject({ status: "Declined", current_student_withdrawn: true, declined_explanation: "Left the school" })
      expect(await placements(sql, [paid.id, plain.id, removed.id])).toEqual({ [paid.id]: "A", [plain.id]: null, [removed.id]: null })

      // Nobody withdrawn comes back by a reopening.
      // Again: only the student who paid is left, and stays.
      await as(sql, HEAD)
      expect((await sql.query<{ w: unknown }>("select public.withdraw_current_student_import($1) as w", [batch])).rows[0].w).toEqual({ withdrawn: 0, kept: 1 })
      await asOwner(sql)
      expect(await refused(sql, HEAD, "select public.withdraw_current_student_import($1)", [randomUUID()])).toBe("not_found")
      expect(await refused(sql, ADMISSIONS, "select public.raise_reopening_request($1, 'The family stays after all.', 'lead')", [plain.id])).toBe("not_permitted")
      expect(await refusal(sql, "update public.leads set status = 'Interviewed', declined_reason = null, declined_explanation = null, declined_at = null, declined_by = null, status_before_decline = null where id = $1", [plain.id])).not.toBe("no refusal")

      // The corrected file: the paid student is on file, the other two are created again.
      const again = await checkAndConfirm(sql, year, rows)
      expect(again.checked.rows.map((r) => r.verdict.verdict).sort()).toEqual(["create", "create", "present"])
      expect(again.confirmed).toMatchObject({ outcome: "imported", created: 2, present: 1, seated: 2 })
    })
  })
})

describe("two at once", () => {
  test("two confirms of one file: one imports, the other is told the rows changed", async () => {
    const { year } = await yearAndClasses(1)
    const rows = [row(2, "FORM 1"), row(3, "FORM 1")]
    const head = await signedIn(HEAD)
    const fileRows: CurrentStudentFileRow[] = rows.map((r) => ({
      sheetRow: r.sheet_row, className: r.class, stream: r.stream, firstName: r.first_name as string, middleName: r.middle_name, lastName: r.last_name as string,
      gender: r.gender as string, dayOrBoarding: r.day_or_boarding, parentName: r.parent_name, parentPhone: r.parent_phone,
    }))
    const checked = await checkCurrentStudentImport(head, year, fileRows)
    if (!checked.ok) throw new Error(JSON.stringify(checked.error))
    expect(checked.data.rows.map((r) => r.verdict.kind)).toEqual(["create", "create"])
    const confirmation = { year, fileName: "form one.xlsx", rowCount: 2, rows: fileRows.map((r, i) => ({ ...r, expected: checked.data.rows[i].expected })) }

    const [one, two] = await Promise.all([confirmCurrentStudentImport(head, confirmation), confirmCurrentStudentImport(await signedIn(HEAD), confirmation)])
    if (!one.ok || !two.ok) throw new Error(JSON.stringify([one, two]))
    const kinds = [one.data.kind, two.data.kind].sort()
    expect(kinds).toEqual(["changed", "imported"])
    const won = one.data.kind === "imported" ? one.data : two.data
    if (won.kind !== "imported") throw new Error("no import")
    expect(won).toMatchObject({ created: 2, present: 0, leaves: 0, refused: 0 })

    // The batch is readable under leads.view, with who ran it; the numbers list reads through the service.
    const batch = await (await signedIn(ADMISSIONS)).from("import_batches").select("kind, file_name, created_count").eq("id", won.batchId).maybeSingle()
    expect(batch.data).toEqual({ kind: "current_students", file_name: "form one.xlsx", created_count: 2 })
    const importer = await head.rpc("import_batch_importers", { batch_ids: [won.batchId] })
    expect(importer.data).toEqual([{ batch_id: won.batchId, importer_name: HEAD.name }])
    const numbers = await getCurrentStudentImportNumbers(head, won.batchId)
    if (!numbers.ok) throw new Error(JSON.stringify(numbers.error))
    expect(numbers.data.map((n) => [n.fromClass, n.className, n.withdrawn])).toEqual([["FORM 1", "FORM 2", false], ["FORM 1", "FORM 2", false]])
    expect(await getCurrentStudentImportNumbers(await signedIn(ADMISSIONS), won.batchId)).toEqual({ ok: false, error: { kind: "forbidden" } })

    // Taken back, so the next run's year is clean.
    expect(await withdrawCurrentStudentImport(await signedIn(ADMISSIONS), won.batchId)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await withdrawCurrentStudentImport(head, won.batchId)).toEqual({ ok: true, data: { withdrawn: 2, kept: 0 } })
    expect(await withdrawCurrentStudentImport(head, won.batchId)).toEqual({ ok: false, error: { kind: "nothing-to-withdraw" } })
  })

  test("an import that draws an Admission Number another lead is taking waits, draws again, and both are saved", async () => {
    const { year } = await yearAndClasses(1)
    const connect = async () => {
      const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
      await sql.connect()
      return sql
    }
    const other = await connect()
    const importing = await connect()
    try {
      // The number both will draw: random() gives the same value after the same seed.
      let seed = 0
      let number = ""
      for (;;) {
        seed = Math.random()
        await other.query("select setseed($1)", [seed])
        number = (await other.query<{ n: string }>("select 'ADMSN-' || lpad(floor(random() * 100000)::integer::text, 5, '0') as n")).rows[0].n
        if ((await other.query("select 1 from public.leads where admission_number = $1", [number])).rowCount === 0) break
      }
      // Another lead takes it and has not committed yet, as a parent's form mid-save.
      await other.query("begin")
      await other.query("select public.set_audit_actor('system')")
      const contact = (await other.query<{ id: string }>("insert into public.guardian_contacts (full_name, phone, origin) values ('MZAZI WA FOMU', public.normalize_phone($1), 'admission_form') returning id", [phone()])).rows[0].id
      await other.query(
        "insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship) values ($1, 'Mtoto Wa Fomu', 'KG 1', $2, 'Day', 'Applied', $3, 'Mother')",
        [number, year, contact],
      )

      const rows = [row(2, "FORM 2")]
      await importing.query("begin")
      const checked = await check(importing, year, rows)
      await importing.query("select setseed($1)", [seed])
      await actAsStaff(importing, HEAD.id)
      const confirming = importing.query<{ c: Confirmed }>("select public.confirm_current_student_import($1, 'f.csv', 1, $2::jsonb) as c", [year, JSON.stringify(rows.map((r) => ({ ...r, expected: checked.rows[0].verdict })))])
      // It waits on the number; the other lead then commits.
      await new Promise((resolve) => setTimeout(resolve, 400))
      await other.query("commit")
      const confirmed = (await confirming).rows[0].c
      expect(confirmed).toMatchObject({ outcome: "imported", created: 1 })
      await importing.query("reset role")
      const made = await imported(importing, confirmed.batch_id as string)
      expect(made[0].admission_number).not.toBe(number)
      expect((await importing.query("select 1 from public.leads where admission_number = $1", [number])).rowCount).toBe(1)
    } finally {
      await importing.query("rollback").catch(() => {})
      await other.query("rollback").catch(() => {})
      await importing.end()
      await other.end()
    }
  })
})

describe("a current student asking about their own seat", () => {
  test("is promised the free desk ahead of a new student who was already in line (Greptile on PR #584)", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await holder(year, c, "Boy", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      // A desk nobody has been given yet: a stream put there with no seat sync, as between two syncs.
      await sql.query("insert into public.streams (enrollment_year, class_name, label, takes, seats, position, opened_by) values ($1, $2, 'A', 'Mixed', 1, 1, $3)", [year, c, MANAGER.id])
      const wouldTake = async (leadId: string) => {
        await as(sql, MANAGER)
        const { rows } = await sql.query<{ o: { would_take: { label: string } | null } }>("select public.lead_seat_outlook($1) as o", [leadId])
        await asOwner(sql)
        return rows[0].o.would_take?.label ?? null
      }
      // The sync will give it to the current student, so the forecasts say the same.
      expect(await wouldTake(student)).toBe("A")
      expect(await wouldTake(applicant)).toBeNull()
      await flushSeats(sql)
      expect(await placements(sql, [student, applicant])).toEqual({ [student]: "A", [applicant]: null })
    })
  })
})
