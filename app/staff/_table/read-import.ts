import "server-only"

import { importFileMessage, type ImportColumn, type ImportFileError } from "@/lib/import"
import { readWorkbookFile } from "@/lib/import/excel"
import { getStaffUser, type StaffMember } from "@/lib/services/staff-auth"
import type { TablePage } from "@/lib/table-page"
import { createClient } from "@/utils/supabase/server"

import { IMPORT_LIMITS, type ImportAnswer } from "./import-plan"
import { refusalText, SIGNED_OUT } from "./take-out"

/**
 * Reads a file picked in a table's Import sheet into cells, for the page's
 * own Server Action (#811, shared since #828). It only reads: what the file
 * changes is worked out on the page, and saved, if at all, by edit mode's own
 * save. The person is checked before the file is opened.
 */
export async function readImport<Key extends string>(
  form: FormData,
  { names, columns, may }: { names: Pick<TablePage<never>, "nouns">; columns: readonly ImportColumn<Key>[]; may: (staff: StaffMember) => boolean },
): Promise<ImportAnswer<Key>> {
  const refused = (error: ImportFileError) => ({ ok: false as const, message: importFileMessage(error).en })
  const file = form instanceof FormData ? form.get("file") : null
  if (!(file instanceof File)) return refused({ kind: "empty" })
  // Read no more than the limit allows.
  if (file.size > IMPORT_LIMITS.maxBytes) return refused({ kind: "too-large", maxBytes: IMPORT_LIMITS.maxBytes })
  const staff = await getStaffUser(await createClient())
  if (!staff.ok) return { ok: false, message: SIGNED_OUT }
  if (!may(staff.data)) return { ok: false, message: refusalText(names, "forbidden") }
  const read = await readWorkbookFile(new Uint8Array(await file.arrayBuffer()), columns, IMPORT_LIMITS)
  return read.ok ? { ok: true, rows: read.data.rows } : refused(read.error)
}
