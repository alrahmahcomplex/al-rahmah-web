import "server-only"

import { listSiblingFollowUpIds } from "@/lib/services/applicant-list"
import type { SiblingFollowUp } from "@/lib/services/leads"

import type { TableSource } from "../_table/take-out"
import { opensStudentPage } from "../no-access/needs"
import { readApplicantRows } from "./applicant-rows"
import { APPLICANTS_TABLE, maySeeSiblingList, type ApplicantRow } from "./board"
import { readImportName } from "./import-name"

// Where Export and Print of the Applicants table read their rows (#819): the
// list the page shows, under the person's own row-level security. The Current
// view of a list a link opened is that list; everything else is the year's.
export const APPLICANTS_SOURCE: TableSource<ApplicantRow> = {
  table: APPLICANTS_TABLE,
  kind: "applicants",
  opens: (staff) => opensStudentPage(staff),
  readRows: async (supabase, { year, staff, state, scope }) => {
    if (year === null) return { ok: false, error: "unavailable" }
    const own = scope === "current_view" ? state.own : {}
    const kind = own.sibling as SiblingFollowUp | undefined
    // The page never opens on a list the person may not see, so only a made-up ask gets here.
    if (kind && !maySeeSiblingList(kind, staff.permissions)) return { ok: false, error: "unavailable" }
    const ids = kind ? await listSiblingFollowUpIds(supabase, kind) : null
    if (ids && !ids.ok) return ids
    const read = await readApplicantRows(supabase, staff, { year, importBatchId: own.import, sibling: kind && ids ? { kind, ids: ids.data } : undefined })
    if (!read.ok) return read
    // Without every next step, a file would say some applicants have none.
    return read.data.stepsRead ? { ok: true, data: read.data.rows } : { ok: false, error: "unavailable" }
  },
  readNames: readImportName,
}
