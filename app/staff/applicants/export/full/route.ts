import type { NextRequest } from "next/server"

import { EXPORT_COLUMNS, exportFileName, exportStudents, studentsCsv } from "@/lib/services/student-export"
import { createClient } from "@/utils/supabase/server"

import { requireStaff } from "../../../session"
import { EXPORT_REFUSALS, parseFullExport, refusalOf } from "./parse"

// Export full data (#819), the Super Admin's alone: every column of the
// student export, as a CSV. The sheet's form posts here, since the list as
// filtered now names every applicant it shows, too many for an address.
// export_leads decides who may have the columns again, caps the rows and
// records the export in the audit history. A refusal is a short plain-text
// answer with its status.
export const dynamic = "force-dynamic"
export const maxDuration = 60

const COLUMNS = EXPORT_COLUMNS.map((column) => column.key)

function plain(status: number, text: string) {
  return new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })
}

export async function POST(request: NextRequest) {
  const staff = await requireStaff()
  // Refused before the database is asked; the database refuses it too.
  if (!staff.superAdmin) return plain(403, EXPORT_REFUSALS.forbidden)

  const filters = parseFullExport(new URLSearchParams(await request.text()))
  if (!filters) return plain(400, EXPORT_REFUSALS.invalid)

  const result = await exportStudents(await createClient(), filters, COLUMNS)
  if (!result.ok) {
    const refusal = refusalOf(result.error)
    return plain(refusal.status, refusal.text)
  }

  // The byte-order mark lets Excel read the names' accents.
  return new Response(`\uFEFF${studentsCsv(result.data)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName()}"`,
      "Cache-Control": "no-store",
      "X-Row-Count": String(result.data.rowCount),
    },
  })
}
