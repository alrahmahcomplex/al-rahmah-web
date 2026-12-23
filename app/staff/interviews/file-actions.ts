"use server"

import { importFileMessage, type ImportFileError } from "@/lib/import"
import { readWorkbookFile } from "@/lib/import/excel"
import { tanzaniaToday } from "@/lib/school-calendar"
import { getStaffUser } from "@/lib/services/staff-auth"
import type { PrintedTable } from "@/lib/table-file"
import { createClient } from "@/utils/supabase/server"

import { opensStudentPage, schoolsSeen } from "../no-access/needs"
import { readAsk, REFUSED, takeOut, type TakeOutAsk } from "./export/take-out"
import { IMPORT_COLUMNS, IMPORT_LIMITS, type ImportRows } from "./import-plan"
import { EDIT_PERMISSIONS } from "./rules"
import { interviewsPaper } from "./table-out"

// Print and Import on the Interviews table (#811). Print reads the rows again
// and records it, as an export does, then answers the pages' words. Import
// only reads the file into cells: what it changes is worked out on the page,
// and saved, if at all, by edit mode's own save.

const SIGNED_OUT = "Your sign-in ran out. Sign in again, then try again."

export async function printInterviews(ask: TakeOutAsk): Promise<{ ok: true; table: PrintedTable; count: number } | { ok: false; message: string }> {
  const staff = await getStaffUser(await createClient())
  if (!staff.ok) return { ok: false, message: SIGNED_OUT }
  const shaped = typeof ask === "object" && ask !== null && [ask.year, ask.scope, ask.list].every((each) => typeof each === "string") && Array.isArray(ask.columns)
  const out = shaped ? readAsk(ask) : null
  if (!out) return { ok: false, message: REFUSED.invalid.text }
  const taken = await takeOut(staff.data, out, "print")
  if (!taken.ok) return { ok: false, message: REFUSED[taken.error].text }
  const table = interviewsPaper(out, { rows: taken.data.rows, sees: schoolsSeen(staff.data), by: staff.data.name, verb: "Printed", today: tanzaniaToday() })
  return { ok: true, table, count: taken.data.count }
}

export async function readInterviewsFile(form: FormData): Promise<{ ok: true; rows: ImportRows } | { ok: false; message: string }> {
  const refused = (error: ImportFileError) => ({ ok: false as const, message: importFileMessage(error).en })
  const file = form instanceof FormData ? form.get("file") : null
  if (!(file instanceof File)) return refused({ kind: "empty" })
  // Read no more than the limit allows.
  if (file.size > IMPORT_LIMITS.maxBytes) return refused({ kind: "too-large", maxBytes: IMPORT_LIMITS.maxBytes })
  const staff = await getStaffUser(await createClient())
  if (!staff.ok) return { ok: false, message: SIGNED_OUT }
  // Import is for staff who can change something in the table.
  const edits = EDIT_PERMISSIONS.some((permission) => staff.data.permissions.includes(permission))
  if (!opensStudentPage(staff.data) || !edits) return { ok: false, message: REFUSED.forbidden.text }
  const read = await readWorkbookFile(new Uint8Array(await file.arrayBuffer()), IMPORT_COLUMNS, IMPORT_LIMITS)
  return read.ok ? { ok: true, rows: read.data.rows } : refused(read.error)
}
