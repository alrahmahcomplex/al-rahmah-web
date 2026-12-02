"use server"

import { revalidatePath } from "next/cache"

import {
  CURRENT_STUDENT_COLUMNS,
  CURRENT_STUDENT_FILE_LIMITS,
  fileRow,
} from "@/lib/current-student-import"
import { importFileMessage } from "@/lib/import"
import { readWorkbookFile } from "@/lib/import/excel"
import { currentAdmissionYear } from "@/lib/school-calendar"
import {
  checkCurrentStudentImport,
  confirmCurrentStudentImport,
  getCurrentStudentImportNumbers,
  withdrawCurrentStudentImport,
  type CheckedCurrentStudentRow,
  type CurrentStudentFileRow,
  type CurrentStudentImportCheck,
  type CurrentStudentImportError,
  type CurrentStudentNumber,
} from "@/lib/services/current-student-import"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { importMessage, type ImportMessage } from "./messages"

// The import of current students (#581, slice B2): check a file, confirm it,
// undo it and read its new Admission Numbers. The database checks
// current_students.manage and leads.view itself and judges every value; the
// checks here only word a signed-out session's answer and keep malformed
// input from reaching it. The year is the Current admission year unless the
// page names a later one.

export type CheckAnswer =
  | { status: "checked"; fileName: string; rowCount: number; rows: CurrentStudentFileRow[]; check: CurrentStudentImportCheck }
  | { status: "refused"; message: ImportMessage }

export type ConfirmAnswer =
  | { status: "imported"; batchId: string; created: number; seated: number; waiting: number }
  | { status: "changed" }
  | { status: "refused"; message: ImportMessage }

export type UndoAnswer = { status: "undone"; withdrawn: number; kept: number } | { status: "refused"; message: ImportMessage }

export type NumbersAnswer = { status: "numbers"; numbers: CurrentStudentNumber[] } | { status: "refused"; message: ImportMessage }

async function headClient() {
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "current_students.manage")
  if (allowed.ok) return { ok: true as const, supabase }
  return { ok: false as const, error: allowed.error === "signed-out" || allowed.error === "unavailable" ? allowed.error : ("forbidden" as const) }
}

const refused = (error: CurrentStudentImportError | { kind: "signed-out" }) => ({ status: "refused" as const, message: importMessage(error) })

// Reads the uploaded file and checks every row. Saves nothing.
export async function checkCurrentStudentUpload(form: FormData): Promise<CheckAnswer> {
  const file = form.get("file")
  if (!(file instanceof File) || file.name.trim() === "") return { status: "refused", message: importFileMessage({ kind: "empty" }) }
  // Read no more than the limit allows.
  if (file.size > CURRENT_STUDENT_FILE_LIMITS.maxBytes) {
    return { status: "refused", message: importFileMessage({ kind: "too-large", maxBytes: CURRENT_STUDENT_FILE_LIMITS.maxBytes }) }
  }
  const client = await headClient()
  if (!client.ok) return refused({ kind: client.error })
  const read = await readWorkbookFile(new Uint8Array(await file.arrayBuffer()), CURRENT_STUDENT_COLUMNS, CURRENT_STUDENT_FILE_LIMITS)
  if (!read.ok) return { status: "refused", message: importFileMessage(read.error) }
  const rows = read.data.rows.map(fileRow)
  // A later year only when the page named one; the database checks it again.
  const current = currentAdmissionYear()
  const asked = Number(form.get("year"))
  const year = Number.isInteger(asked) && asked > current && asked < 3000 ? asked : current
  const check = await checkCurrentStudentImport(client.supabase, year, rows)
  if (!check.ok) return refused(check.error)
  return { status: "checked", fileName: file.name.trim().slice(0, 255), rowCount: rows.length, rows, check: check.data }
}

export type Confirmation = {
  year: number
  fileName: string
  rowCount: number
  rows: (CurrentStudentFileRow & { expected: CheckedCurrentStudentRow["expected"] })[]
}

const TEXT_KEYS = ["className", "firstName", "lastName", "gender"] as const
const MAYBE_KEYS = ["stream", "middleName", "dayOrBoarding", "parentName", "parentPhone"] as const

// The confirmation's shape, as the browser sent it.
function confirmationShape(input: unknown): Confirmation | null {
  if (typeof input !== "object" || input === null) return null
  const { year, fileName, rowCount, rows } = input as Record<string, unknown>
  if (typeof year !== "number" || !Number.isInteger(year)) return null
  if (typeof fileName !== "string" || fileName.trim() === "" || fileName.length > 255) return null
  if (typeof rowCount !== "number" || !Number.isInteger(rowCount) || rowCount < 1 || rowCount > CURRENT_STUDENT_FILE_LIMITS.maxRows) return null
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > rowCount) return null
  for (const row of rows as unknown[]) {
    if (typeof row !== "object" || row === null) return null
    const values = row as Record<string, unknown>
    if (typeof values.sheetRow !== "number" || !Number.isInteger(values.sheetRow)) return null
    if (!TEXT_KEYS.every((key) => typeof values[key] === "string")) return null
    if (!MAYBE_KEYS.every((key) => values[key] === null || typeof values[key] === "string")) return null
    if (typeof values.expected !== "object" || values.expected === null) return null
  }
  return input as Confirmation
}

const seatPages = () => {
  revalidatePath("/staff/seats", "layout")
  revalidatePath("/staff", "page")
  revalidatePath("/staff/reports", "page")
}

// Confirms the checked rows, all or nothing.
export async function confirmCurrentStudentRows(input: Confirmation): Promise<ConfirmAnswer> {
  const confirmation = confirmationShape(input)
  if (!confirmation) return refused({ kind: "invalid", field: null })
  const client = await headClient()
  if (!client.ok) return refused({ kind: client.error })
  const result = await confirmCurrentStudentImport(client.supabase, confirmation)
  if (!result.ok) {
    if (result.error.kind === "uncertain") seatPages()
    return refused(result.error)
  }
  if (result.data.kind === "changed") return { status: "changed" }
  seatPages()
  const { batchId, created, seated, waiting } = result.data
  return { status: "imported", batchId, created, seated, waiting }
}

const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

// Undoes an import: every student of it who has not paid loses the record,
// the Admission Number and the seat.
export async function undoCurrentStudentImport(batchId: string): Promise<UndoAnswer> {
  if (!isId(batchId)) return refused({ kind: "not-found" })
  const client = await headClient()
  if (!client.ok) return refused({ kind: client.error })
  const result = await withdrawCurrentStudentImport(client.supabase, batchId)
  if (!result.ok) {
    if (result.error === "no_access") return refused({ kind: "not-found" })
    if (result.error.kind === "uncertain") seatPages()
    return refused(result.error)
  }
  seatPages()
  return { status: "undone", ...result.data }
}

// The new Admission Numbers of an import, for the list the school gives the parents.
export async function currentStudentNumbers(batchId: string): Promise<NumbersAnswer> {
  if (!isId(batchId)) return refused({ kind: "not-found" })
  const client = await headClient()
  if (!client.ok) return refused({ kind: client.error })
  const result = await getCurrentStudentImportNumbers(client.supabase, batchId)
  if (!result.ok) return refused(result.error)
  return { status: "numbers", numbers: result.data }
}
