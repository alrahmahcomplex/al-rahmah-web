import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { listEnrollmentYearCounts, listYearEnrollments } from "@/lib/services/enrollment-list"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, anonClient, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { noScheduleYear } from "../support/fee-years"
import { ACCOUNTANT, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, daysAgo, open, refusal, streamYears } from "../support/streams"

// The Enrollments page's read (#825): who is on a year's list, that its money
// is the student's record's, and what staff without payments.view, or of one
// school, are sent. Each test puts its students on file inside a transaction
// that is rolled back, in a fee year this file has claimed.

const yearAndClasses = streamYears()

let PLAIN: FixtureStaff
let WITH_MONEY: FixtureStaff
let PRIMARY: FixtureStaff
beforeAll(async () => {
  PLAIN = await createThrowawayStaff(["leads.view"])
  WITH_MONEY = await createThrowawayStaff(["leads.view", "payments.view"])
  PRIMARY = await createThrowawayStaff(["leads.view", "payments.view", "school.primary"])
})

type Row = Record<string, unknown> & { lead_id: string; status: string; since: string | null }
type Answer = { has_schedule: boolean; streams: string[]; students: Row[] }

async function system(sql: Client) {
  await asOwner(sql)
  await sql.query("select public.set_audit_actor('system')")
}

async function readAs(sql: Client, staff: { id: string }, year: number): Promise<Answer> {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
  const { rows } = await sql.query<{ a: Answer }>("select public.year_enrollments($1) as a", [year])
  await asOwner(sql)
  return rows[0].a
}

/** A student who passed, put on file as the database owner. */
async function student(sql: Client, year: number, className: string, { importBatch }: { importBatch?: string } = {}): Promise<string> {
  await system(sql)
  const contact = await sql.query<{ id: string }>(
    "insert into public.guardian_contacts (full_name, phone, origin) values ('ENROLLMENT PARENT', $1, 'front_desk') returning id",
    [`+2557${randomInt(10_000_000, 99_999_999)}`],
  )
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, visit_date,
                               guardian_contact_id, custodian_relationship, import_batch_id, imported_as_enrolled)
     select free.number, $1, $2, $3, 'Day', 'Interviewed', $6, $4, 'Mother', $5, $5::uuid is not null
     from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
           where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0'))
           order by random() limit 1) free
     returning id`,
    [`ENROLLMENT ${randomUUID().slice(0, 6).toUpperCase()}`, className, year, contact.rows[0].id, importBatch ?? null, daysAgo(60)],
  )
  if (importBatch) {
    // As the workbook import enrols one.
    await sql.query("select set_config('app.lead_lifecycle_override', 'import', true)")
    await sql.query("update public.leads set status = 'Enrolled', enrolled_by_import = true where id = $1", [rows[0].id])
    await sql.query("select set_config('app.lead_lifecycle_override', '', true)")
  }
  return rows[0].id
}

async function pay(sql: Client, lead: string, amount: number | null, paidDaysAgo: number, type = "initial_deposit"): Promise<string> {
  await system(sql)
  const { rows } = await sql.query<{ id: string }>(
    "insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by) values ($1, $2, $3, $4, $5) returning id",
    [lead, type, amount, daysAgo(paidDaysAgo), ACCOUNTANT.id],
  )
  await sql.query("select public.recompute_lead_fee($1, 'payment')", [lead])
  return rows[0].id
}

async function grant(sql: Client, lead: string, kind: "staff_child" | "qualified_orphan") {
  await system(sql)
  await sql.query(
    `insert into public.discount_requests (lead_id, kind, note, requested_by, state, decided_by, decided_at)
     values ($1, $2, 'A sample note', $3, 'granted', $3, now())`,
    [lead, kind, MANAGER.id],
  )
  await sql.query("select public.recompute_lead_fee($1, 'discount')", [lead])
}

async function importBatch(sql: Client, on: string): Promise<string> {
  await system(sql)
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.import_batches (kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count, imported_at)
     values ('students', 'sample.xlsx', $1, 1, 1, 0, 0, $2) returning id`,
    [MANAGER.id, on],
  )
  return rows[0].id
}

/** The Academic-year start, 11 January of the year, has come for this student. */
async function yearStarted(sql: Client, year: number, lead: string) {
  await system(sql)
  await sql.query("update public.fee_schedules set academic_year_start = make_date($1, 1, 11) where enrollment_year = $1", [year])
  await sql.query("select public.recompute_lead_fee($1, 'academic_year_start', make_date($2, 1, 12))", [lead, year])
}

/** What each of these students is on the list as; null when not on it. */
const statuses = (answer: Answer, ids: Record<string, string>) =>
  Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, answer.students.find((row) => row.lead_id === id)?.status ?? null]))

test("a year holds its Enrolled students and those holding a First instalment or Deposit priority, and no one else", async () => {
  const {
    year,
    classes: [className],
  } = await yearAndClasses(1, ["STD 1", "STD 2", "STD 3"])
  await inRolledBackTransaction(async (sql) => {
    // The Academic-year start is still to come, so a First instalment holds a seat and doesn't enrol.
    const before = (await readAs(sql, WITH_MONEY, year)).students.length
    // 21:30 UTC on 1 September is 2 September in Tanzania.
    const batch = await importBatch(sql, "2026-09-01T21:30:00Z")
    const ids = {
      enrolled: await student(sql, year, className),
      firstInstalment: await student(sql, year, className),
      deposit: await student(sql, year, className),
      declined: await student(sql, year, className),
      nothingPaid: await student(sql, year, className),
      belowDeposit: await student(sql, year, className),
      preFormOneOnly: await student(sql, year, className),
      imported: await student(sql, year, className, { importBatch: batch }),
      archived: await student(sql, year, className),
      currentUnpaid: await addCurrentStudent(sql, year, className),
      currentDeposit: await addCurrentStudent(sql, year, className),
    }
    await pay(sql, ids.enrolled, 2_000_000, 9, "full_payment")
    await pay(sql, ids.firstInstalment, 300_000, 20)
    await pay(sql, ids.firstInstalment, 500_000, 8, "first_instalment")
    await pay(sql, ids.deposit, 300_000, 7)
    await pay(sql, ids.declined, 300_000, 7)
    await pay(sql, ids.belowDeposit, 100_000, 7)
    await pay(sql, ids.preFormOneOnly, 450_000, 7, "pre_form_one_fee")
    await pay(sql, ids.archived, 2_000_000, 6, "full_payment")
    await pay(sql, ids.currentDeposit, 300_000, 5)
    await flushSeats(sql)
    await sql.query("update public.leads set status = 'Declined', declined_reason = 'Family changed plans' where id = $1", [ids.declined])
    await sql.query("update public.leads set closure = 'Archived', closure_reason = 'Duplicate record' where id = $1", [ids.archived])

    const money = await readAs(sql, WITH_MONEY, year)
    expect(statuses(money, ids)).toEqual({
      enrolled: "Enrolled",
      firstInstalment: "First instalment",
      deposit: "Deposit",
      declined: null,
      nothingPaid: null,
      belowDeposit: null,
      preFormOneOnly: null,
      imported: "Enrolled",
      archived: "Enrolled",
      currentUnpaid: null,
      currentDeposit: "Deposit",
    })
    expect(money.students).toHaveLength(before + 6)
    const row = (id: string) => money.students.find((each) => each.lead_id === id)!
    expect(row(ids.enrolled)).toMatchObject({ since: daysAgo(9), enrolled_by: "payment" })
    expect(row(ids.firstInstalment)).toMatchObject({ since: daysAgo(8), enrolled_by: null })
    expect(row(ids.imported)).toMatchObject({ since: "2026-09-02", enrolled_by: "import", imported: true, total_paid: 0 })
    expect(row(ids.archived)).toMatchObject({ closure: "Archived" })

    // The same students for someone without payments.view: a seat is dated from the day it was first held.
    const plain = await readAs(sql, PLAIN, year)
    expect(plain.students.map((each) => each.lead_id)).toEqual(money.students.map((each) => each.lead_id))
    const plainRow = (id: string) => plain.students.find((each) => each.lead_id === id)!
    expect(plainRow(ids.enrolled)).toMatchObject({ status: "Enrolled", since: daysAgo(9) })
    expect(plainRow(ids.firstInstalment)).toMatchObject({ status: "Holding a seat", since: daysAgo(20) })
    expect(plainRow(ids.deposit)).toMatchObject({ status: "Holding a seat", since: daysAgo(7) })

    // The year list counts the same students.
    await actAsStaff(sql, PLAIN.id)
    const counts = await sql.query<{ n: number }>("select student_count::integer as n from public.enrollment_year_counts() where enrollment_year = $1", [year])
    expect(counts.rows[0].n).toBe(money.students.length)
  })
})

test("the money is the student's record's, with a discount, a refund, an adjustment and a waived fee", async () => {
  const {
    year,
    classes: [className],
  } = await yearAndClasses(1, ["STD 1", "STD 2", "STD 3"])
  await inRolledBackTransaction(async (sql) => {
    const ids = {
      plain: await student(sql, year, className),
      staffChild: await student(sql, year, className),
      refunded: await student(sql, year, className),
      adjusted: await student(sql, year, className),
      orphan: await student(sql, year, className),
      // Paid in full, then given a discount: the balance is below zero.
      overpaid: await student(sql, year, className),
      atYearStart: await student(sql, year, className),
    }
    await pay(sql, ids.plain, 300_000, 10)
    await grant(sql, ids.staffChild, "staff_child")
    await pay(sql, ids.staffChild, 1_200_000, 2, "first_instalment")
    const taker = await pay(sql, ids.refunded, 700_000, 12)
    const lost = await sql.query<{ id: string }>(
      `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
       values ($1, $2, $3, 'A', 'Mixed', $1, $4, 'whole_fee') returning id`,
      [ids.refunded, year, className, taker],
    )
    await sql.query(
      `insert into public.school_fee_refunds (lead_id, lost_seat_id, amount, refunded_on, recorded_by, request_id) values ($1, $2, 250000, $3, $4, $5)`,
      [ids.refunded, lost.rows[0].id, daysAgo(4), ACCOUNTANT.id, randomUUID()],
    )
    await sql.query("select public.recompute_lead_fee($1, 'refund')", [ids.refunded])
    const wrong = await pay(sql, ids.adjusted, 900_000, 11)
    await sql.query(
      `insert into public.payment_adjustments (payment_id, lead_id, reason, payment_type, amount, paid_on, recorded_by)
       values ($1, $2, 'Wrong amount', 'initial_deposit', 350000, $3, $4)`,
      [wrong, ids.adjusted, daysAgo(11), ACCOUNTANT.id],
    )
    await sql.query("select public.recompute_lead_fee($1, 'payment_adjustment')", [ids.adjusted])
    await grant(sql, ids.orphan, "qualified_orphan")
    await pay(sql, ids.orphan, null, 6, "fee_waived")
    await pay(sql, ids.overpaid, 2_000_000, 9, "full_payment")
    await grant(sql, ids.overpaid, "staff_child")
    await pay(sql, ids.atYearStart, 800_000, 15, "first_instalment")
    await yearStarted(sql, year, ids.atYearStart)

    const answer = await readAs(sql, WITH_MONEY, year)
    await actAsStaff(sql, WITH_MONEY.id)
    for (const [name, id] of Object.entries(ids)) {
      const row = answer.students.find((each) => each.lead_id === id)!
      const { rows } = await sql.query(
        `select school_fee, total_paid::integer as total_paid, balance::integer as balance, discount, discount_percent, priority,
                priority_reached_on::text as priority_on, enrolled_on::text as enrolled_on, enrolled_trigger, enrolled_payment_type,
                first_amount, second_amount, first_due::text as first_due, second_due::text as second_due, third_due::text as third_due
         from public.lead_school_fee($1)`,
        [id],
      )
      const record = rows[0]
      expect(row, name).toMatchObject({
        school_fee: record.school_fee,
        total_paid: record.total_paid,
        balance: record.balance,
        discount: record.discount,
        discount_percent: record.discount_percent,
        status: record.enrolled_on ? "Enrolled" : record.priority,
        since: record.enrolled_on ?? record.priority_on,
      })
      const covers = [record.first_amount, record.first_amount + record.second_amount, record.school_fee]
      const number = covers.findIndex((amount) => amount > record.total_paid)
      expect([row.next_instalment, row.next_due], name).toEqual(number === -1 ? [null, null] : [number + 1, [record.first_due, record.second_due, record.third_due][number]])
    }
    const row = (id: string) => answer.students.find((each) => each.lead_id === id)!
    expect(row(ids.staffChild)).toMatchObject({ status: "First instalment", enrolled_by: null, discount: "staff_child", discount_percent: 25, next_instalment: 3 })
    expect(row(ids.refunded)).toMatchObject({ status: "Deposit", total_paid: 450_000, next_instalment: 1 })
    expect(row(ids.adjusted)).toMatchObject({ status: "Deposit", total_paid: 350_000 })
    expect(row(ids.orphan)).toMatchObject({ enrolled_by: "fee_waived", school_fee: 0, balance: 0, next_instalment: null, next_due: null })
    expect(Number(row(ids.overpaid).balance)).toBeLessThan(0)
    expect(row(ids.atYearStart)).toMatchObject({ enrolled_by: "academic_year_start", since: `${year}-01-11`, next_instalment: 2 })
  })
})

test("without payments.view the answer holds no amount, discount, payment or Seat priority", async () => {
  const {
    year,
    classes: [className],
  } = await yearAndClasses(1, ["STD 1", "STD 2", "STD 3"])
  await inRolledBackTransaction(async (sql) => {
    const orphan = await student(sql, year, className)
    await grant(sql, orphan, "qualified_orphan")
    await pay(sql, orphan, null, 6, "fee_waived")
    const first = await student(sql, year, className)
    await pay(sql, first, 800_000, 5, "first_instalment")
    const deposit = await student(sql, year, className)
    await pay(sql, deposit, 300_000, 5)

    const plain = await readAs(sql, PLAIN, year)
    for (const id of [orphan, first, deposit]) {
      expect(Object.keys(plain.students.find((each) => each.lead_id === id)!).sort()).toEqual([
        "admission_number", "class_name", "closure", "day_or_boarding", "gender", "imported", "lead_id", "since", "status", "stream", "student_name",
      ])
    }
    expect(Object.keys(plain).sort()).toEqual(["has_schedule", "streams", "students"])
    // The two seats differ by nothing but who holds them.
    const [a, b] = [first, deposit].map((id) => plain.students.find((each) => each.lead_id === id)!)
    expect([a.status, a.since]).toEqual([b.status, b.since])
    expect(JSON.stringify(plain)).not.toMatch(/First instalment|Deposit|waived|orphan|instalment|TZS|fee"|paid|balance/i)
    // The rows come newest student first, whoever reads them.
    expect((await readAs(sql, WITH_MONEY, year)).students.map((each) => each.lead_id)).toEqual(plain.students.map((each) => each.lead_id))
  })
})

test("a person who sees one school gets only its students, streams and counts", async () => {
  const {
    year,
    classes: [primary],
  } = await yearAndClasses(1, ["STD 1", "STD 2", "STD 3"])
  const {
    classes: [secondary],
  } = await yearAndClasses(1, ["FORM 1", "FORM 2", "FORM 3"])
  await inRolledBackTransaction(async (sql) => {
    await system(sql)
    await actAsStaff(sql, MANAGER.id)
    await open(sql, year, primary, "Kilimanjaro", "Mixed", 5)
    await open(sql, year, secondary, "Meru", "Mixed", 5)
    const child = await student(sql, year, primary)
    await pay(sql, child, 300_000, 5)
    const other = await student(sql, year, secondary)
    await pay(sql, other, 300_000, 5)
    await flushSeats(sql)

    const all = await readAs(sql, WITH_MONEY, year)
    expect(statuses(all, { child, other })).toEqual({ child: "Deposit", other: "Deposit" })
    expect(all.students.find((each) => each.lead_id === child)!.stream).toBe("Kilimanjaro")
    expect(all.streams).toEqual(expect.arrayContaining(["Kilimanjaro", "Meru"]))

    const one = await readAs(sql, PRIMARY, year)
    expect(statuses(one, { child, other })).toEqual({ child: "Deposit", other: null })
    expect(one.streams).toContain("Kilimanjaro")
    expect(one.streams).not.toContain("Meru")
    await actAsStaff(sql, PRIMARY.id)
    const counts = await sql.query<{ n: number }>("select student_count::integer as n from public.enrollment_year_counts() where enrollment_year = $1", [year])
    expect(counts.rows[0].n).toBe(one.students.length)
  })
})

// Full table's custodians (#826).
test("the custodians are those of the list, for the person's schools, and their phones need leads.export", async () => {
  const CONTACTS = await createThrowawayStaff(["leads.view", "leads.export", "school.primary"])
  const {
    year,
    classes: [primary],
  } = await yearAndClasses(1, ["STD 1", "STD 2", "STD 3"])
  const {
    classes: [secondary],
  } = await yearAndClasses(1, ["FORM 1", "FORM 2", "FORM 3"])
  await inRolledBackTransaction(async (sql) => {
    const [child, unpaid] = [await student(sql, year, primary), await student(sql, year, primary)]
    const other = await student(sql, year, secondary)
    const current = await addCurrentStudent(sql, year, primary)
    for (const id of [child, other, current]) await pay(sql, id, 300_000, 5)
    await system(sql)
    const contact = async (id: string) => (await sql.query("select c.full_name, c.phone from public.leads l left join public.guardian_contacts c on c.id = l.guardian_contact_id where l.id = $1", [id])).rows[0]

    type Custodian = { lead_id: string; custodian_name: string | null; custodian_phone?: string | null }
    const custodians = async (staff: { id: string }, phones: boolean | null) => {
      await asOwner(sql)
      await actAsStaff(sql, staff.id)
      const { rows } = await sql.query<{ a: Custodian[] }>("select public.enrollment_custodians($1, $2) as a", [year, phones])
      await asOwner(sql)
      return rows[0].a
    }

    // The same students as the list, whoever reads.
    const all = await custodians(PLAIN, false)
    expect(all.map((each) => each.lead_id).sort()).toEqual((await readAs(sql, PLAIN, year)).students.map((each) => each.lead_id).sort())
    expect(all.map((each) => each.lead_id)).toEqual(expect.arrayContaining([child, other, current]))
    expect(all.map((each) => each.lead_id)).not.toContain(unpaid)
    expect(all.find((each) => each.lead_id === child)).toEqual({ lead_id: child, custodian_name: (await contact(child)).full_name })
    expect(all.find((each) => each.lead_id === current)?.custodian_name).toBe((await contact(current)).full_name)
    // Not a phone in it, though the money is allowed.
    for (const staff of [PLAIN, WITH_MONEY]) expect(JSON.stringify(await custodians(staff, false))).not.toMatch(/phone|\+255/)

    const withPhones = await custodians(CONTACTS, true)
    expect(withPhones.find((each) => each.lead_id === child)).toEqual({ lead_id: child, custodian_name: "ENROLLMENT PARENT", custodian_phone: (await contact(child)).phone })
    // One school's person gets only its students.
    expect(withPhones.map((each) => each.lead_id)).not.toContain(other)

    for (const staff of [PLAIN, WITH_MONEY])
      for (const phones of [true, null]) {
        await asOwner(sql)
        await actAsStaff(sql, staff.id)
        expect(await refusal(sql, "select public.enrollment_custodians($1, $2)", [year, phones])).toBe("forbidden")
      }
  })
})

test("a student with no stream has none, and a stream with no label goes by its class", async () => {
  const {
    year,
    classes: [className, waiting],
  } = await yearAndClasses(2, ["STD 1", "STD 2", "STD 3", "STD 4"])
  await inRolledBackTransaction(async (sql) => {
    await actAsStaff(sql, MANAGER.id)
    await open(sql, year, className, "", "Mixed", 5)
    const placed = await student(sql, year, className)
    await pay(sql, placed, 300_000, 5)
    const without = await student(sql, year, waiting)
    await pay(sql, without, 300_000, 5)
    await flushSeats(sql)
    const plain = await readAs(sql, PLAIN, year)
    expect(plain.students.find((each) => each.lead_id === placed)!.stream).toBe(className)
    expect(plain.students.find((each) => each.lead_id === without)!.stream).toBeNull()
  })
})

describe("the service", () => {
  // Every role holds leads.view; the agent's refusal is in the api-surface test.
  test("refuses the signed out and the secret key", async () => {
    for (const client of [anonClient(), secretClient()]) {
      expect(await listYearEnrollments(client, 2027)).toEqual({ ok: false, error: "forbidden" })
      expect(await listEnrollmentYearCounts(client)).toEqual({ ok: false, error: "forbidden" })
    }
    await inRolledBackTransaction(async (sql) => {
      await sql.query("set local role authenticated")
      expect(await refusal(sql, "select * from public.enrollment_holders(2027, true)", [])).toMatch(/permission denied/)
    })
  })

  test("reads the seeded year with the money, and with none for staff without payments.view", async () => {
    const [money, plain] = await Promise.all([signedIn(WITH_MONEY), signedIn(PLAIN)].map(async (client) => listYearEnrollments(await client, 2027)))
    if (!money.ok || !plain.ok) throw new Error("the list could not be read")
    const seeded = (list: typeof money, number: string) => (list.ok ? list.data.students.find((each) => each.admissionNumber === number) : undefined)
    expect(seeded(money, "ADMSN-90902")).toMatchObject({
      status: "Deposit",
      since: "2026-09-25",
      money: { enrolledBy: null, schoolFee: 2_000_000, discount: null, totalPaid: 300_000, balance: 1_700_000, next: { number: 1, due: "2026-11-01" } },
    })
    expect(seeded(money, "ADMSN-90904")).toMatchObject({ status: "Enrolled", since: "2026-09-26", money: { enrolledBy: "payment", balance: 0, next: null } })
    expect(seeded(money, "ADMSN-90905")).toBeUndefined()
    expect(plain.data.students.length).toBeGreaterThan(0)
    expect(plain.data.students.every((each) => each.money === null)).toBe(true)
    expect(seeded(plain, "ADMSN-90903")).toMatchObject({ status: "Holding a seat", since: "2026-09-24" })
  })

  test("a year with no Fee schedule opens, with no one on it", async () => {
    const list = await listYearEnrollments(await signedIn(WITH_MONEY), await noScheduleYear())
    expect(list).toEqual({ ok: true, data: { hasSchedule: false, streams: [], students: [] } })
  })

  test("an imported Enrolled student of a year with no Fee schedule is listed, with no amounts", async () => {
    const year = await noScheduleYear()
    await inRolledBackTransaction(async (sql) => {
      const id = await student(sql, year, "STD 1", { importBatch: await importBatch(sql, "2026-09-02T09:00:00Z") })
      const answer = await readAs(sql, WITH_MONEY, year)
      expect(answer.has_schedule).toBe(false)
      expect(answer.students.find((each) => each.lead_id === id)).toMatchObject({ status: "Enrolled", enrolled_by: "import", school_fee: null, total_paid: null, balance: null, next_instalment: null })
    })
  })
})
