import "server-only"

import { listYearCustodians, listYearEnrollments } from "@/lib/services/enrollment-list"

import type { MadeTableSource } from "../_table/take-out"
import { opensStudentPage } from "../no-access/needs"
import { boardRows, enrollmentsTable, NOUNS, type BoardRow } from "./board"

// Where Export and Print of the Enrollments table read it (#826). The columns
// depend on the person's permissions and the year's streams, so each request
// reads the year again on the person's own session and makes the table from
// that. The custodians are read only for Full table, a year in one go, and
// their phones only when that column goes out.
export const ENROLLMENTS_SOURCE: MadeTableSource<BoardRow> = {
  names: { nouns: NOUNS, yearly: true },
  kind: "enrollments",
  opens: (staff) => opensStudentPage(staff),
  make: async (supabase, { year, staff }) => {
    if (year === null) return { ok: false, error: "unavailable" }
    const list = await listYearEnrollments(supabase, year)
    if (!list.ok) return { ok: false, error: "unavailable" }
    const { students, streams } = list.data
    const table = enrollmentsTable({ money: staff.permissions.includes("payments.view"), streams })
    return {
      ok: true,
      data: {
        table,
        readRows: async (session, { columns = [] }) => {
          const rows = boardRows(students)
          const phones = columns.includes("custodian_phone")
          if (!phones && !columns.includes("custodian")) return { ok: true, data: rows }
          const custodians = await listYearCustodians(session, year, { phones })
          // A student who left the list between the two reads has no custodian here: the file would call that "none".
          if (!custodians.ok || !rows.every((row) => custodians.data.has(row.id))) return { ok: false, error: "unavailable" }
          return { ok: true, data: rows.map((row) => ({ ...row, custodian: custodians.data.get(row.id) })) }
        },
      },
    }
  },
}
