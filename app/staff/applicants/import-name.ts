import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { tanzaniaTime } from "@/lib/school-calendar"
import { getStudentImport } from "@/lib/services/student-import"
import type { FilterNames, TableState } from "@/lib/table-page"

/** What "Filtered by" calls the import a link opened the list on: its file, its day and who ran it, read here for the screen and the printed page alike. */
export async function readImportName(supabase: SupabaseClient, own: TableState["own"]): Promise<FilterNames> {
  if (!own.import) return {}
  const batch = await getStudentImport(supabase, own.import)
  if (!batch.ok || !batch.data) return { import: "Applicants created by an import that can't be found" }
  const { fileName, importedAt, importedBy } = batch.data
  return { import: `Applicants created by the import of ${fileName} on ${tanzaniaTime(importedAt)}${importedBy ? ` by ${importedBy}` : ""}` }
}
