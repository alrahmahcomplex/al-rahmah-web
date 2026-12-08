import { formatCount } from "@/lib/format"
import type { ImportColumn, ImportRecord } from "@/lib/import"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"
import type {
  CheckedCurrentStudentRow,
  CurrentStudentClassForecast,
  CurrentStudentFileRow,
  CurrentStudentNumber,
  CurrentStudentRefusedField,
} from "@/lib/services/current-student-import"

// The file of the import of current students (#581, slice B2) and the words
// and tables built from its check, shared by the screen and its actions. The
// database judges every value; this only reads the file's columns, says why
// a row was refused and lays out what the check found.

export type CurrentStudentColumnKey =
  | "className"
  | "stream"
  | "firstName"
  | "middleName"
  | "lastName"
  | "gender"
  | "dayOrBoarding"
  | "parentName"
  | "parentPhone"

// The file's columns, in the empty file's order. The last three may be left
// out or empty (prototype v24: outlined).
export const CURRENT_STUDENT_COLUMNS: readonly (ImportColumn<CurrentStudentColumnKey> & { header: string })[] = [
  { key: "className", header: "Class" },
  { key: "stream", header: "Stream" },
  { key: "firstName", header: "First name" },
  { key: "middleName", header: "Middle name" },
  { key: "lastName", header: "Last name" },
  { key: "gender", header: "Boy or girl" },
  { key: "dayOrBoarding", header: "Day or boarding", optional: true },
  { key: "parentName", header: "Parent’s name", optional: true },
  { key: "parentPhone", header: "Parent’s phone", optional: true },
]

// The limits of this import (the lead's decisions on #581): an Excel file
// is larger than a CSV for the same rows.
export const CURRENT_STUDENT_FILE_LIMITS = {
  maxBytes: 750 * 1024,
  maxRows: 1000,
  maxUnpackedBytes: 16 * 1024 * 1024,
  maxEntries: 200,
} as const

export const CURRENT_STUDENT_FILE_ACCEPT =
  ".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"

const orNull = (value: string) => (value.trim() === "" ? null : value)

// A row of the file as the database takes it: every value as typed.
export function fileRow(record: ImportRecord<CurrentStudentColumnKey>): CurrentStudentFileRow {
  const { cells } = record
  return {
    sheetRow: record.sheetRow,
    className: cells.className,
    stream: orNull(cells.stream),
    firstName: cells.firstName,
    middleName: orNull(cells.middleName),
    lastName: cells.lastName,
    gender: cells.gender,
    dayOrBoarding: orNull(cells.dayOrBoarding),
    parentName: orNull(cells.parentName),
    parentPhone: orNull(cells.parentPhone),
  }
}

// The cells of a file row, for the refused-rows file.
export function rowCells(row: CurrentStudentFileRow): Record<CurrentStudentColumnKey, string> {
  return {
    className: row.className,
    stream: row.stream ?? "",
    firstName: row.firstName,
    middleName: row.middleName ?? "",
    lastName: row.lastName,
    gender: row.gender,
    dayOrBoarding: row.dayOrBoarding ?? "",
    parentName: row.parentName ?? "",
    parentPhone: row.parentPhone ?? "",
  }
}

const FIELD_COLUMN: Record<Exclude<CurrentStudentRefusedField, "duplicate">, CurrentStudentColumnKey> = {
  class: "className",
  stream: "stream",
  first_name: "firstName",
  middle_name: "middleName",
  last_name: "lastName",
  gender: "gender",
  day_or_boarding: "dayOrBoarding",
  parent_name: "parentName",
  parent_phone: "parentPhone",
}

const headerOf = (key: CurrentStudentColumnKey) => CURRENT_STUDENT_COLUMNS.find((column) => column.key === key)?.header ?? key

// Why a row cannot be imported, in the prototype's words: “Boy or girl” is empty.
export function refusalReason(field: CurrentStudentRefusedField, row: CurrentStudentFileRow): string {
  if (field === "duplicate") return "The same student is on another row"
  const key = FIELD_COLUMN[field]
  // A parent needs both: the empty one of the two is the one to fill in.
  const value = rowCells(row)[key]
  return `“${headerOf(key)}” is ${value.trim() === "" ? "empty" : "not right"}`
}

// The refused rows of a check, each with its reason, in sheet order.
export function refusedRows(
  rows: readonly CurrentStudentFileRow[],
  checked: readonly CheckedCurrentStudentRow[],
): { row: CurrentStudentFileRow; reason: string }[] {
  const byRow = new Map(rows.map((row) => [row.sheetRow, row]))
  return checked.flatMap((each) => {
    const row = byRow.get(each.sheetRow)
    if (!row || each.verdict.kind !== "refused") return []
    return [{ row, reason: refusalReason(each.verdict.field, row) }]
  })
}

// The note over the table: how many rows cannot be imported and why, once each.
export function refusedNote(refused: readonly { reason: string }[]): string {
  const reasons = [...new Set(refused.map((each) => each.reason))]
  const n = refused.length
  return `${n === 1 ? "1 row cannot" : `${formatCount(n)} rows cannot`} be imported: ${reasons.join("; ")}. Download ${n === 1 ? "it" : "them"}, correct ${n === 1 ? "it" : "them"} and upload that file.`
}

export type MoveRow = {
  // The class in the file, and the class the students move up to.
  from: LeadClass
  to: LeadClass | null
  students: number
  // Null where the class has no stream for the year, or the students leave.
  seated: number | null
  waiting: number | null
}

const classBefore = (className: LeadClass): LeadClass | null => {
  const index = LEAD_CLASSES.indexOf(className)
  return index > 0 ? LEAD_CLASSES[index - 1] : null
}

// The check's table (prototype v24, "Check"): each class in the file, the
// class it moves up to and the desks the forecast gives; FORM 4 last, leaving.
export function moveRows(classes: readonly CurrentStudentClassForecast[], leaving: number): MoveRow[] {
  const rows: MoveRow[] = classes.flatMap((each) => {
    const from = classBefore(each.className)
    if (!from) return []
    return [
      {
        from,
        to: each.className,
        students: each.students,
        seated: each.hasStreams ? each.seated : null,
        waiting: each.hasStreams ? each.waiting : null,
      },
    ]
  })
  rows.sort((a, b) => LEAD_CLASSES.indexOf(a.from) - LEAD_CLASSES.indexOf(b.from))
  if (leaving > 0) rows.push({ from: "FORM 4", to: null, students: leaving, seated: null, waiting: null })
  return rows
}

export function countVerdicts(checked: readonly CheckedCurrentStudentRow[]) {
  const counts = { create: 0, present: 0, leaves: 0, refused: 0 }
  for (const each of checked) counts[each.verdict.kind] += 1
  return counts
}

// The rows of the empty file and of the two downloads, as sheets of text.
export const TEMPLATE_HEADERS = CURRENT_STUDENT_COLUMNS.map((column) => column.header)

export function refusedSheet(refused: readonly { row: CurrentStudentFileRow; reason: string }[]): string[][] {
  return [
    [...TEMPLATE_HEADERS, "Reason", "Sheet row"],
    ...refused.map(({ row, reason }) => {
      const cells = rowCells(row)
      return [...CURRENT_STUDENT_COLUMNS.map((column) => cells[column.key]), reason, String(row.sheetRow)]
    }),
  ]
}

const classAndStream = (className: string, label: string | null) => (label ? `${className} ${label}` : className)

// The list the class teachers give the parents: one row a student, by the
// class they were in, then name. Withdrawn students are left out.
export function numbersSheet(numbers: readonly CurrentStudentNumber[]): string[][] {
  const kept = numbers.filter((each) => !each.withdrawn)
  kept.sort(
    (a, b) =>
      LEAD_CLASSES.indexOf(a.fromClass) - LEAD_CLASSES.indexOf(b.fromClass) ||
      (a.fromLabel ?? "").localeCompare(b.fromLabel ?? "") ||
      a.studentName.localeCompare(b.studentName),
  )
  return [
    ["Class in the file", "Student", "Admission Number", "Class", "Stream"],
    ...kept.map((each) => [
      classAndStream(each.fromClass, each.fromLabel),
      each.studentName,
      each.admissionNumber,
      each.className,
      each.streamLabel ?? "",
    ]),
  ]
}

// "students-2026.xlsx" → "students-2026-refused-rows.xlsx"
export const downloadName = (fileName: string, suffix: string) => `${fileName.replace(/\.(xlsx|csv)$/i, "")}-${suffix}.xlsx`
