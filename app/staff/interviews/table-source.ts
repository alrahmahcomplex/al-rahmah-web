import "server-only"

import { listYearInterviews } from "@/lib/services/interview-list"
import { listYearReleaseStatus } from "@/lib/services/result-release"

import type { TableSource } from "../_table/take-out"
import { opensStudentPage } from "../no-access/needs"
import { INTERVIEWS_TABLE, type BoardRow } from "./board"
import { boardRows } from "./rows"

// Where Export and Print of the Interviews table read their rows (#811): the
// same year's list the page shows, under the person's own row-level security.
export const INTERVIEWS_SOURCE: TableSource<BoardRow> = {
  table: INTERVIEWS_TABLE,
  kind: "interviews",
  opens: (staff) => opensStudentPage(staff),
  readRows: async (supabase, { year }) => {
    if (year === null) return { ok: false, error: "unavailable" }
    const [list, statuses] = await Promise.all([listYearInterviews(supabase, year), listYearReleaseStatus(supabase, year)])
    return list.ok && statuses.ok ? { ok: true, data: boardRows(list.data, statuses.data) } : { ok: false, error: "unavailable" }
  },
}
