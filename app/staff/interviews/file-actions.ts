"use server"

import { importFileMessage, type ImportFileError } from "@/lib/import"
import { readWorkbookFile } from "@/lib/import/excel"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { printTable, refusalText, SIGNED_OUT, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { opensStudentPage } from "../no-access/needs"
import { INTERVIEWS_TABLE } from "./board"
import { IMPORT_COLUMNS, IMPORT_LIMITS, type ImportRows } from "./import-plan"
import { EDIT_PERMISSIONS } from "./rules"
import { INTERVIEWS_SOURCE } from "./table-source"

// Print and Import on the Interviews table (#811). Print reads the rows again
// and records it, as an export does, then answers the pages' words. Import
// only reads the file into cells: what it changes is worked out on the page,
// and saved, if at all, by edit mode's own save.

export async function printInterviews(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(INTERVIEWS_SOURCE, ask)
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
  if (!opensStudentPage(staff.data) || !edits) return { ok: false, message: refusalText(INTERVIEWS_TABLE, "forbidden") }
  const read = await readWorkbookFile(new Uint8Array(await file.arrayBuffer()), IMPORT_COLUMNS, IMPORT_LIMITS)
  return read.ok ? { ok: true, rows: read.data.rows } : refused(read.error)
}
