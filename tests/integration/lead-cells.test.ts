import { randomInt, randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { assignApplicant, getApplicantAssignee } from "@/lib/services/applicant-assignees"
import { registerForInterview } from "@/lib/services/interviews"
import { getCellChange, previewLeadFee, saveLeadCells, type LeadCellChange } from "@/lib/services/lead-cells"
import { declineLead } from "@/lib/services/lead-closure"
import { createLead, type LeadClass } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn, unusedAdmissionNumber } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// Saving the standard table's cells (#796): save_lead_cells, preview_lead_fee
// and lead_cell_change, against local Supabase. Each test makes students of
// its own; the seeded ones are only read.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

const EDITS = ["leads.view", "leads.edit", "interviews.record", "visits.record", "interview_payments.record", "payments.view"]

let editor: SupabaseClient
let editorName: string

beforeAll(async () => {
  const staff = await createThrowawayStaff(EDITS)
  editor = await signedIn(staff)
  editorName = staff.name
})

// A student registered for interview, no result yet, fee Not Paid: Visited
// from a walk-in, or Applied from the Admission form.
async function registeredStudent(className: LeadClass = "STD 2", { applied = false } = {}) {
  // The Admission form creates with the secret key, as the public form does.
  const created = await createLead(applied ? secretClient() : await signedIn(ADMISSIONS), {
    guardian: {
      // A leading 05 keeps it clear of the seeded 700 000 numbers and the
      // other files' numbers.
      contact: { fullName: "Cells Parent", relationship: "Mother", phone: `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Cells ${randomUUID().slice(0, 8)}`, className, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: applied ? { kind: "admission-form" } : { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return { leadId: created.data.leadId, interviewId: registered.data.interviewId }
}

type Stored = {
  class_name: string
  day_or_boarding: string
  gender: string | null
  status: string
  interview_date: string | null
  result: string | null
  score: string | null
  fee_status: string
  locked_amount: number | null
}

async function stored(leadId: string, interviewId: string): Promise<Stored> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<Stored>(
      `select l.class_name::text, l.day_or_boarding::text, l.gender::text, l.status::text,
              i.interview_date::text, i.result::text, i.score::text, i.fee_status::text, i.locked_amount
       from public.leads l join public.interviews i on i.lead = l.id
       where l.id = $1 and i.id = $2`,
      [leadId, interviewId],
    )
    return rows[0]
  })
}

function outcomes(cells: { field: string; outcome: string; code?: string; reason?: string; now?: unknown }[]) {
  return Object.fromEntries(cells.map(({ field, ...rest }) => [field, rest]))
}

async function save(client: SupabaseClient, leadId: string, interviewId: string | null, changes: LeadCellChange[]) {
  const saved = await saveLeadCells(client, leadId, interviewId, changes)
  if (!saved.ok) throw new Error(`save failed: ${saved.error}`)
  return saved.data
}

describe("saving a student's changed cells", () => {
  test("saves every group through today's saves, with their side effects", async () => {
    const { leadId, interviewId } = await registeredStudent()
    const before = await stored(leadId, interviewId)

    const saved = await save(editor, leadId, interviewId, [
      { field: "class_name", from: "STD 2", to: "STD 3" },
      { field: "day_or_boarding", from: "Day", to: "Boarding" },
      { field: "gender", from: before.gender as "Boy" | "Girl" | null, to: "Girl" },
      { field: "interviewed_on", from: null, to: today },
      { field: "result", from: null, to: "Passed" },
      { field: "score", from: null, to: 72.5 },
      { field: "interview_fee", from: "Not Paid", to: "Paid" },
    ])

    expect(saved.cells.map((cell) => cell.outcome)).toEqual(Array(7).fill("saved"))
    expect(saved.assigneeCleared).toBeNull()
    const after = await stored(leadId, interviewId)
    expect(after).toMatchObject({
      class_name: "STD 3",
      day_or_boarding: "Boarding",
      gender: "Girl",
      // The first result moves the student on, as Record result does.
      status: "Interviewed",
      interview_date: today,
      result: "Passed",
      score: "72.5",
      fee_status: "Paid",
    })
    expect(after.locked_amount).not.toBeNull()
  })

  test("refuses one group and still saves the others", async () => {
    const { leadId, interviewId } = await registeredStudent()
    const before = await stored(leadId, interviewId)

    const saved = await save(editor, leadId, interviewId, [
      { field: "gender", from: before.gender as "Boy" | "Girl" | null, to: "Boy" },
      { field: "interviewed_on", from: null, to: today },
      { field: "result", from: null, to: "Passed" },
      { field: "score", from: null, to: 150 },
    ])

    expect(outcomes(saved.cells)).toEqual({
      gender: { outcome: "saved" },
      score: { outcome: "refused", code: "invalid", reason: "score_out_of_range" },
      interviewed_on: { outcome: "refused", code: "partner_refused" },
      result: { outcome: "refused", code: "partner_refused" },
    })
    expect(await stored(leadId, interviewId)).toMatchObject({ gender: "Boy", result: null, score: null, status: "Visited" })
    // A cell never given a value has no change on record.
    expect(await getCellChange(editor, leadId, interviewId, "result")).toEqual({ ok: true, data: null })
  })

  test("refuses a first result on an Applied student from staff who can't record the visit", async () => {
    const { leadId, interviewId } = await registeredStudent("STD 2", { applied: true })
    const noVisits = await signedIn(await createThrowawayStaff(EDITS.filter((p) => p !== "visits.record")))
    const before = await stored(leadId, interviewId)
    expect(before.status).toBe("Applied")

    const saved = await save(noVisits, leadId, interviewId, [
      { field: "gender", from: before.gender as "Boy" | "Girl" | null, to: "Boy" },
      { field: "interviewed_on", from: null, to: today },
      { field: "result", from: null, to: "Passed" },
      { field: "score", from: null, to: 60 },
    ])
    expect(outcomes(saved.cells)).toEqual({
      gender: { outcome: "saved" },
      interviewed_on: { outcome: "refused", code: "not_permitted" },
      result: { outcome: "refused", code: "not_permitted" },
      score: { outcome: "refused", code: "not_permitted" },
    })
    expect(await stored(leadId, interviewId)).toMatchObject({ gender: "Boy", result: null, status: "Applied" })
  })

  test("refuses a cell someone changed since, and says who changed it, when and to what", async () => {
    const { leadId, interviewId } = await registeredStudent()
    const manager = await signedIn(MANAGER)
    const moved = await manager.rpc("update_lead_details", { lead_id: leadId, changes: { class_name: "STD 4" } })
    expect(moved.error).toBeNull()
    const recorded = await (await signedIn(ADMISSIONS)).rpc("record_interview_result", {
      interview_id: interviewId,
      interviewed_on: today,
      outcome: "Failed",
      score: 40,
    })
    expect(recorded.error).toBeNull()

    const saved = await save(editor, leadId, interviewId, [
      // Stale: the screen showed STD 2.
      { field: "class_name", from: "STD 2", to: "STD 3" },
      // Stale, and its partner refused with it.
      { field: "result", from: null, to: "Passed" },
      { field: "interviewed_on", from: today, to: yesterday },
      // Untouched since: saved.
      { field: "day_or_boarding", from: "Day", to: "Boarding" },
    ])

    expect(outcomes(saved.cells)).toEqual({
      class_name: { outcome: "refused", code: "stale", now: "STD 4" },
      result: { outcome: "refused", code: "stale", now: "Failed" },
      interviewed_on: { outcome: "refused", code: "partner_refused" },
      day_or_boarding: { outcome: "saved" },
    })
    expect(await stored(leadId, interviewId)).toMatchObject({ class_name: "STD 4", day_or_boarding: "Boarding", result: "Failed", score: "40" })

    const classChange = await getCellChange(editor, leadId, null, "class_name")
    expect(classChange).toMatchObject({ ok: true, data: { actorKind: "staff", staffName: MANAGER.name, value: "STD 4" } })
    const resultChange = await getCellChange(editor, leadId, interviewId, "result")
    expect(resultChange).toMatchObject({ ok: true, data: { actorKind: "staff", staffName: ADMISSIONS.name, value: "Failed" } })
    // The editor's own save is the newest change of Day or boarding.
    expect(await getCellChange(editor, leadId, null, "day_or_boarding")).toMatchObject({
      ok: true,
      data: { staffName: editorName, value: "Boarding" },
    })
    // Another student's interview is not this student's.
    const other = await registeredStudent()
    expect(await getCellChange(editor, leadId, other.interviewId, "result")).toEqual({ ok: false, error: "not_found" })
  })

  test("a cell already holding its new value is no conflict", async () => {
    const { leadId, interviewId } = await registeredStudent()
    const manager = await signedIn(MANAGER)
    expect((await manager.rpc("update_lead_details", { lead_id: leadId, changes: { day_or_boarding: "Boarding" } })).error).toBeNull()

    const saved = await save(editor, leadId, interviewId, [{ field: "day_or_boarding", from: "Day", to: "Boarding" }])
    expect(outcomes(saved.cells)).toEqual({ day_or_boarding: { outcome: "saved" } })
  })

  test("refuses every cell of a closed student", async () => {
    const { leadId, interviewId } = await registeredStudent()
    expect(await declineLead(await signedIn(MANAGER), leadId, { reason: "Fees or cost" })).toEqual({ ok: true, data: null })

    const saved = await save(editor, leadId, interviewId, [
      { field: "day_or_boarding", from: "Day", to: "Boarding" },
      { field: "interview_fee", from: "Not Paid", to: "Paid" },
    ])
    expect(outcomes(saved.cells)).toEqual({
      day_or_boarding: { outcome: "refused", code: "closed" },
      interview_fee: { outcome: "refused", code: "closed" },
    })
    expect(await stored(leadId, interviewId)).toMatchObject({ day_or_boarding: "Day", fee_status: "Not Paid" })
    // A cell the caller may not change is refused for that first, as today's saves do.
    const cashier = await signedIn(await createThrowawayStaff(["leads.view", "interview_payments.record"]))
    expect(outcomes((await save(cashier, leadId, interviewId, [{ field: "class_name", from: "STD 2", to: "STD 3" }])).cells)).toEqual({
      class_name: { outcome: "refused", code: "not_permitted" },
    })
    expect(await previewLeadFee(editor, leadId, { dayOrBoarding: "Boarding" })).toEqual({ ok: false, error: "lead_closed" })
  })

  test("refuses the groups a caller has no permission for, and saves the rest", async () => {
    const { leadId, interviewId } = await registeredStudent()
    const cashier = await signedIn(await createThrowawayStaff(["leads.view", "interview_payments.record"]))

    const saved = await save(cashier, leadId, interviewId, [
      { field: "interview_fee", from: "Not Paid", to: "Paid" },
      { field: "class_name", from: "STD 2", to: "STD 3" },
      { field: "result", from: null, to: "Passed" },
    ])
    expect(outcomes(saved.cells)).toEqual({
      interview_fee: { outcome: "saved" },
      class_name: { outcome: "refused", code: "not_permitted" },
      result: { outcome: "refused", code: "not_permitted" },
    })
    expect(await stored(leadId, interviewId)).toMatchObject({ class_name: "STD 2", result: null, fee_status: "Paid" })

    // Staff with none of the three permissions can't call it at all.
    const reader = await signedIn(await createThrowawayStaff(["leads.view"]))
    expect(await saveLeadCells(reader, leadId, interviewId, [{ field: "class_name", from: "STD 2", to: "STD 3" }])).toEqual({
      ok: false,
      error: "forbidden",
    })
  })

  test("refuses a malformed change whole", async () => {
    const { leadId, interviewId } = await registeredStudent()
    const twice: LeadCellChange[] = [
      { field: "class_name", from: "STD 2", to: "STD 3" },
      { field: "class_name", from: "STD 2", to: "STD 4" },
    ]
    expect(await saveLeadCells(editor, leadId, interviewId, twice)).toEqual({ ok: false, error: "invalid" })
    // An interview cell needs its interview.
    expect(await saveLeadCells(editor, leadId, null, [{ field: "result", from: null, to: "Passed" }])).toEqual({ ok: false, error: "invalid" })
    expect(await stored(leadId, interviewId)).toMatchObject({ class_name: "STD 2" })
  })
})

describe("resetting a saved result", () => {
  const reset = (result: "Passed" | "Failed", score: number): LeadCellChange[] => [
    { field: "interviewed_on", from: today, to: null },
    { field: "result", from: result, to: null },
    { field: "score", from: score, to: null },
  ]
  const recorded = async () => {
    const student = await registeredStudent()
    await save(editor, student.leadId, student.interviewId, [
      { field: "interviewed_on", from: null, to: today },
      { field: "result", from: null, to: "Passed" },
      { field: "score", from: null, to: 72.5 },
    ])
    return student
  }

  test("empties the date, result and score, puts the student back to Visited, and can be recorded again", async () => {
    const { leadId, interviewId } = await recorded()
    expect(await stored(leadId, interviewId)).toMatchObject({ status: "Interviewed", result: "Passed" })

    const saved = await save(editor, leadId, interviewId, reset("Passed", 72.5))
    expect(saved.cells.map((cell) => cell.outcome)).toEqual(["saved", "saved", "saved"])
    expect(await stored(leadId, interviewId)).toMatchObject({ status: "Visited", interview_date: null, result: null, score: null })
    // The history keeps who took it back.
    const change = await getCellChange(editor, leadId, interviewId, "result")
    expect(change).toMatchObject({ ok: true, data: { staffName: editorName, value: null } })

    await save(editor, leadId, interviewId, [
      { field: "interviewed_on", from: null, to: today },
      { field: "result", from: null, to: "Failed" },
      { field: "score", from: null, to: 31 },
    ])
    expect(await stored(leadId, interviewId)).toMatchObject({ status: "Interviewed", result: "Failed" })
  })

  test("shows a sent result as changed since, so it isn't sent or ready", async () => {
    const { leadId, interviewId } = await recorded()
    await save(editor, leadId, interviewId, [{ field: "interview_fee", from: "Not Paid", to: "Paid" }])
    const sent = await (await signedIn(ADMISSIONS)).rpc("release_result", { interview_id: interviewId, channel: "sms" })
    expect(sent.error).toBeNull()
    await save(editor, leadId, interviewId, reset("Passed", 72.5))
    const status = await editor.rpc("interview_release_status", { interview_ids: [interviewId] })
    expect(status.data).toMatchObject([{ result: null, changed_since_sent: true, ready_to_send: false }])
  })

  test("keeps an Enrolled student Enrolled", async () => {
    const { leadId, interviewId } = await recorded()
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.leads set status = 'Enrolled' where id = $1", [leadId])
      await sql.query("select public.clear_interview_result($1)", [interviewId])
      const { rows } = await sql.query("select l.status::text, i.result from public.leads l join public.interviews i on i.lead = l.id where l.id = $1", [leadId])
      expect(rows).toEqual([{ status: "Enrolled", result: null }])
    })
  })

  test("keeps a retaken student at Interviewed while another interview has a result", async () => {
    const { leadId, interviewId } = await recorded()
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      // The same interview again under an S/N of its own, as an earlier sitting with a result.
      await sql.query(
        `insert into public.interviews
         select (jsonb_populate_record(i, jsonb_build_object('id', gen_random_uuid(), 'serial_number', 999999))).*
         from public.interviews i where i.id = $1`,
        [interviewId],
      )
      await sql.query("select public.clear_interview_result($1)", [interviewId])
      const { rows } = await sql.query("select l.status::text, i.result from public.leads l join public.interviews i on i.lead = l.id where i.id = $1 and l.id = $2", [
        interviewId,
        leadId,
      ])
      expect(rows).toEqual([{ status: "Interviewed", result: null }])
    })
  })

  test("refuses emptying only the result, a colleague's newer result, a closed student and staff who can't record", async () => {
    const { leadId, interviewId } = await recorded()
    const kept = { status: "Interviewed", interview_date: today, result: "Passed", score: "72.5" }

    const half = await save(editor, leadId, interviewId, [{ field: "result", from: "Passed", to: null }])
    expect(outcomes(half.cells)).toEqual({ result: { outcome: "refused", code: "invalid", reason: "incomplete" } })

    const stale = await save(editor, leadId, interviewId, reset("Failed", 72.5))
    expect(outcomes(stale.cells)).toEqual({
      result: { outcome: "refused", code: "stale", now: "Passed" },
      interviewed_on: { outcome: "refused", code: "partner_refused" },
      score: { outcome: "refused", code: "partner_refused" },
    })

    const viewer = await signedIn(await createThrowawayStaff(["leads.view", "leads.edit"]))
    const denied = await save(viewer, leadId, interviewId, reset("Passed", 72.5))
    expect(denied.cells.map((cell) => "code" in cell && cell.code)).toEqual(Array(3).fill("not_permitted"))
    // The step itself is the database's own: no signed-in staff member can call it.
    const direct = await editor.rpc("clear_interview_result", { target_id: interviewId })
    expect(direct.error).not.toBeNull()
    expect(await stored(leadId, interviewId)).toMatchObject(kept)

    const declined = await declineLead(await signedIn(ADMISSIONS), leadId, { reason: "Fees or cost" })
    expect(declined.ok).toBe(true)
    const closed = await save(editor, leadId, interviewId, reset("Passed", 72.5))
    expect(closed.cells.map((cell) => "code" in cell && cell.code)).toEqual(Array(3).fill("closed"))
    expect(await stored(leadId, interviewId)).toMatchObject({ ...kept, status: "Declined" })
  })
})

describe("the School fee an unsaved change would give", () => {
  test("is the fee the save would give, and writes nothing", async () => {
    // A student in 2027, the seeded year with a Fee schedule, whatever the
    // date the test runs on.
    const leadId = randomUUID()
    const number = await unusedAdmissionNumber()
    const bands = await asSystem(async (sql) => {
      const contact = await sql.query<{ id: string }>(
        "insert into public.guardian_contacts (full_name, phone, origin) values ('FEE PREVIEW PARENT', $1, 'front_desk') returning id",
        [`+2555${String(randomInt(0, 100_000_000)).padStart(8, "0")}`],
      )
      await sql.query(
        `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, visit_date, guardian_contact_id, custodian_relationship)
         values ($1, $2, $3, 'STD 2', 2027, 'Day', 'Visited', date '2026-09-14', $4, 'Mother')`,
        [leadId, number, `FEE PREVIEW ${randomUUID().slice(0, 8).toUpperCase()}`, contact.rows[0].id],
      )
      const { rows } = await sql.query<{ day: number; boarding: number; upper_boarding: number }>(
        `select lower.day_fee as day, lower.boarding_fee as boarding, upper.boarding_fee as upper_boarding
         from public.fee_band_amounts lower, public.fee_band_amounts upper
         where lower.enrollment_year = 2027 and lower.band = public.fee_band_of('STD 2')
           and upper.enrollment_year = 2027 and upper.band = public.fee_band_of('STD 5')`,
      )
      return rows[0]
    })

    expect(await previewLeadFee(editor, leadId, { dayOrBoarding: "Boarding" })).toEqual({
      ok: true,
      data: { hasSchedule: true, changes: true, schoolFee: bands.day, schoolFeeAfter: bands.boarding, assigneeCleared: null },
    })
    expect(await previewLeadFee(editor, leadId, { className: "STD 5", dayOrBoarding: "Boarding" })).toMatchObject({
      ok: true,
      data: { schoolFeeAfter: bands.upper_boarding },
    })

    // Without payments.view: whether it changes, no amounts.
    const noFees = await signedIn(await createThrowawayStaff(["leads.view", "school.primary", "school.secondary"]))
    expect(await previewLeadFee(noFees, leadId, { dayOrBoarding: "Boarding" })).toEqual({
      ok: true,
      data: { hasSchedule: true, changes: true, schoolFee: null, schoolFeeAfter: null, assigneeCleared: null },
    })

    const unchanged = await inRolledBackTransaction(async (sql) => {
      const lead = await sql.query("select class_name::text, day_or_boarding::text from public.leads where id = $1", [leadId])
      const log = await sql.query("select 1 from public.audit_log where table_name = 'leads' and row_id = $1 and action = 'update'", [leadId])
      return { lead: lead.rows[0], updates: log.rowCount }
    })
    expect(unchanged).toEqual({ lead: { class_name: "STD 2", day_or_boarding: "Day" }, updates: 0 })
  })
})

describe("a student of a school the caller can't see", () => {
  test("is refused by all three functions", async () => {
    const { leadId, interviewId } = await registeredStudent("FORM 1")
    const primaryOnly = await signedIn(await createThrowawayStaff([...EDITS, "school.primary"]))
    const refused = { ok: false, error: "no_access", school: "secondary" }

    expect(await saveLeadCells(primaryOnly, leadId, interviewId, [{ field: "day_or_boarding", from: "Day", to: "Boarding" }])).toEqual(refused)
    expect(await previewLeadFee(primaryOnly, leadId, { dayOrBoarding: "Boarding" })).toEqual(refused)
    expect(await getCellChange(primaryOnly, leadId, interviewId, "result")).toEqual(refused)
    expect(await stored(leadId, interviewId)).toMatchObject({ day_or_boarding: "Day" })
  })
})

// The Save check's assignee line (#799): the preview says whom a Class change
// would remove, as the save would, and removes no one.
describe("the assignee a Class change would remove", () => {
  test("is named only when the assignee's role can't see the new school", async () => {
    const { leadId, interviewId } = await registeredStudent("STD 2")
    const head = await createThrowawayStaff(["leads.view", "leads.assign"])
    const primaryOnly = await createThrowawayStaff(["leads.view", "school.primary"])
    await asSystem((sql) => sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, primaryOnly.roleId]))
    expect(await assignApplicant(await signedIn(head), leadId, primaryOnly.id)).toMatchObject({ ok: true })

    expect(await previewLeadFee(editor, leadId, { className: "FORM 1" })).toMatchObject({ ok: true, data: { assigneeCleared: primaryOnly.name } })
    expect(await previewLeadFee(editor, leadId, { className: "STD 5" })).toMatchObject({ ok: true, data: { assigneeCleared: null } })
    expect(await previewLeadFee(editor, leadId, { dayOrBoarding: "Boarding" })).toMatchObject({ ok: true, data: { assigneeCleared: null } })
    // Rolled back: the assignee stays, and the class is as it was.
    expect(await getApplicantAssignee(await signedIn(head), leadId)).toMatchObject({ ok: true, data: { id: primaryOnly.id } })
    expect(await stored(leadId, interviewId)).toMatchObject({ class_name: "STD 2" })
  })
})

