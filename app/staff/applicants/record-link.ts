import { DEFAULT_ROWS } from "@/components/kit/rows"
import { parseYear } from "@/lib/list-board"
import { parseTableState } from "@/lib/table-page"

import { APPLICANTS_TABLE, applicantsHref } from "./board"

// Open full record in the Applicants side sheet carries the list it came from
// in `from`, marked "applicants:", so the record's title reads
// "Applicants › name" and leads back to that same list, as Interviews does.

const MARK = "applicants:"

/** The record's address from the Applicants list at `listHref`. */
export function recordFromApplicants(leadId: string, listHref: string): string {
  const query = listHref.split("?")[1] ?? ""
  return `/staff/applicants/${leadId}?from=${encodeURIComponent(MARK + query)}`
}

/**
 * The list to go back to, read from the record's `from`; null when the record
 * was not opened from Applicants. Only what the list reads survives, so the
 * link can lead nowhere but the Applicants list.
 */
export function applicantsBackHref(from: string | string[] | undefined): string | null {
  const text = Array.isArray(from) ? from[0] : from
  if (!text?.startsWith(MARK)) return null
  const params = new URLSearchParams(text.slice(MARK.length))
  return applicantsHref(parseYear(params.get("year") ?? undefined) ?? null, { ...parseTableState(APPLICANTS_TABLE, params), open: null }, params.has("rows") ? null : DEFAULT_ROWS)
}
