import "server-only"

import { formatCount } from "@/lib/format"
import { UUID } from "@/lib/list-board"
import { EXPORT_ROW_CAP, type ExportFilters, type StudentExportError } from "@/lib/services/student-export"

// Export full data's fields (built by query.ts) read back as the filters.
// Anything it can't read is refused rather than guessed: an export always
// holds what was asked.

export function parseFullExport(params: URLSearchParams): ExportFilters | null {
  const scope = params.get("scope")
  if (scope === "all") return { closure: "all" }
  if (scope === "year") {
    const year = params.get("year") ?? ""
    return /^2\d{3}$/.test(year) ? { closure: "all", enrollmentYear: Number(year) } : null
  }
  if (scope !== "shown") return null
  // Every applicant the list shows, each once. More than one export holds is
  // left to the database, which says how many.
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean).map((id) => id.toLowerCase())
  if (ids.length === 0 || ids.length > 20_000 || !ids.every((id) => UUID.test(id)) || new Set(ids).size !== ids.length) return null
  return { leadIds: ids }
}

// What the browser shows when the route refuses, as plain text. The menu
// hides what the person may not have, so these are rare.
export const EXPORT_REFUSALS = {
  invalid: "This export can't be read. Open Export full data again.",
  forbidden: "Only the Super Admin can export full data.",
  unavailable: "The export could not be made. Try again in a moment.",
} as const

export function tooManyMessage(rowCount: number | null): string {
  const cap = formatCount(EXPORT_ROW_CAP)
  const found = rowCount === null ? "" : ` (${formatCount(rowCount)})`
  return `More applicants match${found} than one export holds, ${cap}. Export one Enrollment year at a time, or filter the list first.`
}

// The status and text for each refusal.
export function refusalOf(error: StudentExportError): { status: number; text: string } {
  switch (error.kind) {
    case "forbidden":
      return { status: 403, text: EXPORT_REFUSALS.forbidden }
    case "invalid":
      return { status: 400, text: EXPORT_REFUSALS.invalid }
    case "too-many":
      return { status: 413, text: tooManyMessage(error.rowCount) }
    case "unavailable":
      return { status: 503, text: EXPORT_REFUSALS.unavailable }
  }
}
