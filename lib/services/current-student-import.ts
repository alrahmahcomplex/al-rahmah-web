import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass, LeadStatus } from "./leads"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// Importing the school's current students (#581, ADR 0009): the heads of
// school give last year's list, and each student is put on file one class
// up with a new Admission Number and holds a seat. The database reads the
// rows, gives each its verdict and, on confirm, checks every verdict again
// under one lock before it writes anything
// (supabase/migrations/20270214100100_current_student_import.sql). Reading
// the file itself is the import screen's work. Every call needs
// current_students.manage, which the database checks.

/** One row of the file, as text. The database cleans and judges every value. */
export type CurrentStudentFileRow = {
  // The row's number in the sheet, from 2 (row 1 is the headings).
  sheetRow: number
  // The student's class now, such as "STD 3".
  className: string
  stream: string | null
  firstName: string
  middleName: string | null
  lastName: string
  // "Boy" or "Girl".
  gender: string
  // "Day" or "Boarding"; empty means Day.
  dayOrBoarding: string | null
  // Both or neither.
  parentName: string | null
  parentPhone: string | null
}

export type CurrentStudentRefusedField =
  | "class"
  | "stream"
  | "first_name"
  | "middle_name"
  | "last_name"
  | "gender"
  | "day_or_boarding"
  | "parent_name"
  | "parent_phone"
  // Another row of the file has the same class, stream and name.
  | "duplicate"

export type CurrentStudentVerdict =
  | { kind: "refused"; field: CurrentStudentRefusedField }
  // FORM 4: the student leaves the school and nothing is created.
  | { kind: "leaves" }
  // Already on file from an earlier import, a removed student included.
  | { kind: "present"; lead: { id: string; admissionNumber: string; status: LeadStatus } }
  | {
      kind: "create"
      // The class the student moves up to.
      className: LeadClass
      label: string | null
      // The earlier row of the file that names the same parent, if any.
      familyRow: number | null
      // The Family on file the parent's number matches; staff confirm it later.
      family: { contactId: string; fullName: string } | null
    }

// The verdict as the database gave it. Confirm sends it back unchanged, and
// the database compares it with the verdict then.
type DbVerdict =
  | { verdict: "refused"; field: CurrentStudentRefusedField }
  | { verdict: "leaves" }
  | { verdict: "present"; lead: { id: string; admission_number: string; status: LeadStatus } }
  | {
      verdict: "create"
      class_name: LeadClass
      label: string | null
      family_row: number | null
      family: { contact_id: string; full_name: string } | null
    }

export type CheckedCurrentStudentRow = { sheetRow: number; verdict: CurrentStudentVerdict; expected: DbVerdict }

export type CurrentStudentClassForecast = {
  className: LeadClass
  students: number
  // False: the class has no stream in the year, so nobody gets a desk and nobody waits.
  hasStreams: boolean
  seated: number
  waiting: number
}

export type CurrentStudentImportCheck = {
  year: number
  rows: CheckedCurrentStudentRow[]
  // A forecast, in the file's order: seats can change before the import is confirmed.
  classes: CurrentStudentClassForecast[]
}

export type CurrentStudentImportError =
  | { kind: "forbidden" }
  // `year`: before the Current admission year. Otherwise the rows themselves.
  | { kind: "invalid"; field: string | null }
  // The year has no Fee schedule yet.
  | { kind: "no-schedule" }
  | { kind: "nothing-to-import" }
  | { kind: "not-found" }
  | { kind: "nothing-to-withdraw" }
  | { kind: "unavailable" }
  // An error that may hide a saved import.
  | { kind: "uncertain" }

export type CurrentStudentImportOutcome =
  | {
      kind: "imported"
      batchId: string
      created: number
      present: number
      leaves: number
      refused: number
      // The desks the new students really got, and how many wait.
      seated: number
      waiting: number
    }
  // The rows whose verdict changed since the check. Nothing was saved.
  | { kind: "changed"; changed: { sheetRow: number; verdict: CurrentStudentVerdict }[] }

export type CurrentStudentNumber = {
  leadId: string
  // The class and stream in the file.
  fromClass: LeadClass
  fromLabel: string | null
  className: LeadClass
  // Their stream in the new class; null while they wait or the class has none.
  streamLabel: string | null
  seated: boolean
  studentName: string
  admissionNumber: string
  status: LeadStatus
  withdrawn: boolean
}

type DbError = { message: string; code?: string; details?: string | null }

function refusal(error: DbError): CurrentStudentImportError | null {
  // 42501: the function isn't granted to the caller at all, as for someone signed out.
  if (error.message === "not_permitted" || error.code === "42501") return { kind: "forbidden" }
  if (error.message === "invalid") {
    let field: string | null = null
    try {
      field = (JSON.parse(error.details ?? "") as { field?: string }).field ?? null
    } catch {
      field = null
    }
    return { kind: "invalid", field }
  }
  if (error.message === "no_schedule") return { kind: "no-schedule" }
  if (error.message === "nothing_to_import") return { kind: "nothing-to-import" }
  // A malformed id is a missing import, not an outage.
  if (error.message === "not_found" || error.code === "22P02") return { kind: "not-found" }
  if (error.message === "nothing_to_withdraw") return { kind: "nothing-to-withdraw" }
  return null
}

const rowToDb = (row: CurrentStudentFileRow) => ({
  sheet_row: row.sheetRow,
  class: row.className,
  stream: row.stream,
  first_name: row.firstName,
  middle_name: row.middleName,
  last_name: row.lastName,
  gender: row.gender,
  day_or_boarding: row.dayOrBoarding,
  parent_name: row.parentName,
  parent_phone: row.parentPhone,
})

function verdictFromDb(verdict: DbVerdict): CurrentStudentVerdict {
  switch (verdict.verdict) {
    case "refused":
      return { kind: "refused", field: verdict.field }
    case "leaves":
      return { kind: "leaves" }
    case "present":
      return { kind: "present", lead: { id: verdict.lead.id, admissionNumber: verdict.lead.admission_number, status: verdict.lead.status } }
    case "create":
      return {
        kind: "create",
        className: verdict.class_name,
        label: verdict.label,
        familyRow: verdict.family_row,
        family: verdict.family && { contactId: verdict.family.contact_id, fullName: verdict.family.full_name },
      }
  }
}

/** What the file's rows would do in `year`. Saves nothing. */
export async function checkCurrentStudentImport(
  supabase: SupabaseClient,
  year: number,
  rows: readonly CurrentStudentFileRow[],
): Promise<Result<CurrentStudentImportCheck, CurrentStudentImportError>> {
  const { data, error } = await supabase.rpc("check_current_student_import", { schedule_year: year, rows: rows.map(rowToDb) })
  if (error) {
    const refused = refusal(error)
    if (refused) return { ok: false, error: refused }
    console.error("Could not check an import of current students", error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  const answer = data as {
    enrollment_year: number
    rows: { sheet_row: number; verdict: DbVerdict }[]
    classes: { class_name: LeadClass; students: number; has_streams: boolean; seated: number; waiting: number }[]
  }
  return {
    ok: true,
    data: {
      year: answer.enrollment_year,
      rows: answer.rows.map((row) => ({ sheetRow: row.sheet_row, verdict: verdictFromDb(row.verdict), expected: row.verdict })),
      classes: answer.classes.map((each) => ({
        className: each.class_name,
        students: Number(each.students),
        hasStreams: each.has_streams,
        seated: Number(each.seated),
        waiting: Number(each.waiting),
      })),
    },
  }
}

/**
 * Confirms a checked import, all or nothing. `rows` are the file's rows,
 * each with the `expected` its check returned; `rowCount` is every row the
 * file held. If any verdict changed since the check, nothing is saved and
 * the changed rows come back.
 */
export async function confirmCurrentStudentImport(
  supabase: SupabaseClient,
  confirmation: { year: number; fileName: string; rowCount: number; rows: readonly (CurrentStudentFileRow & { expected: CheckedCurrentStudentRow["expected"] })[] },
): Promise<Result<CurrentStudentImportOutcome, CurrentStudentImportError>> {
  const { data, error } = await supabase.rpc("confirm_current_student_import", {
    schedule_year: confirmation.year,
    file_name: confirmation.fileName,
    row_count: confirmation.rowCount,
    rows: confirmation.rows.map((row) => ({ ...rowToDb(row), expected: row.expected })),
  })
  if (error) {
    const refused = refusal(error)
    if (refused) return { ok: false, error: refused }
    console.error("Could not confirm an import of current students", error)
    return { ok: false, error: { kind: "uncertain" } }
  }
  const answer = data as
    | { outcome: "imported"; batch_id: string; created: number; present: number; leaves: number; refused: number; seated: number; waiting: number }
    | { outcome: "changed"; rows: { sheet_row: number; verdict: DbVerdict }[] }
  if (answer.outcome === "changed") {
    return { ok: true, data: { kind: "changed", changed: answer.rows.map((row) => ({ sheetRow: row.sheet_row, verdict: verdictFromDb(row.verdict) })) } }
  }
  return {
    ok: true,
    data: {
      kind: "imported",
      batchId: answer.batch_id,
      created: Number(answer.created),
      present: Number(answer.present),
      leaves: Number(answer.leaves),
      refused: Number(answer.refused),
      seated: Number(answer.seated),
      waiting: Number(answer.waiting),
    },
  }
}

/**
 * Takes a whole import back: every student of it who has not paid is
 * Declined and stops counting as on file, so a corrected file imports them
 * again. Students who have paid stay, counted as `kept`.
 */
export async function withdrawCurrentStudentImport(
  supabase: SupabaseClient,
  batchId: string,
): Promise<Result<{ withdrawn: number; kept: number }, CurrentStudentImportError> | NoAccess> {
  const { data, error } = await supabase.rpc("withdraw_current_student_import", { batch_id: batchId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    const refused = refusal(error)
    if (refused) return { ok: false, error: refused }
    console.error("Could not withdraw an import of current students", error)
    return { ok: false, error: { kind: "uncertain" } }
  }
  const answer = data as { withdrawn: number; kept: number }
  return { ok: true, data: { withdrawn: Number(answer.withdrawn), kept: Number(answer.kept) } }
}

/** An import's students with their new Admission Numbers: the list the school gives the parents. */
export async function getCurrentStudentImportNumbers(
  supabase: SupabaseClient,
  batchId: string,
): Promise<Result<CurrentStudentNumber[], CurrentStudentImportError>> {
  const { data, error } = await supabase.rpc("current_student_import_numbers", { batch_id: batchId })
  if (error) {
    const refused = refusal(error)
    if (refused) return { ok: false, error: refused }
    console.error("Could not read an import's Admission Numbers", error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  type Row = {
    lead_id: string
    from_class: LeadClass
    from_label: string | null
    class_name: LeadClass
    stream_label: string | null
    seated: boolean
    student_name: string
    admission_number: string
    status: LeadStatus
    withdrawn: boolean
  }
  return {
    ok: true,
    data: (data as Row[]).map((row) => ({
      leadId: row.lead_id,
      fromClass: row.from_class,
      fromLabel: row.from_label,
      className: row.class_name,
      streamLabel: row.stream_label,
      seated: row.seated,
      studentName: row.student_name,
      admissionNumber: row.admission_number,
      status: row.status,
      withdrawn: row.withdrawn,
    })),
  }
}

/**
 * An import of current students by its id: its file name and the year its
 * students were put on file for, for the result card reopened from the
 * page's address. Null when there is none (or none the caller may read: the
 * table's policy gives these batches to leads.view).
 */
export async function getCurrentStudentImport(
  supabase: SupabaseClient,
  batchId: string,
): Promise<Result<{ id: string; fileName: string; year: number | null } | null, CurrentStudentImportError>> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) return { ok: true, data: null }
  const { data, error } = await supabase
    .from("import_batches")
    .select("id, file_name")
    .eq("kind", "current_students")
    .eq("id", batchId)
    .maybeSingle()
    .overrideTypes<{ id: string; file_name: string } | null, { merge: false }>()
  if (error) {
    console.error("Could not read an import of current students", error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  if (!data) return { ok: true, data: null }
  // Every student of one import is in one year.
  const lead = await supabase
    .from("leads")
    .select("enrollment_year")
    .eq("import_batch_id", data.id)
    .limit(1)
    .maybeSingle()
    .overrideTypes<{ enrollment_year: number } | null, { merge: false }>()
  if (lead.error) {
    console.error("Could not read the year of an import of current students", lead.error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  return { ok: true, data: { id: data.id, fileName: data.file_name, year: lead.data?.enrollment_year ?? null } }
}
