import { DEFAULT_ROWS } from "@/components/kit/rows"
import { parseYear } from "@/lib/list-board"

import { enrollmentsHref, parseEnrollments } from "./board"

// View full record in the Enrollments side sheet carries the list it came
// from in `from`, marked "enrollments:", so the record's Back leads to that
// same list, as from Interviews.

const MARK = "enrollments:"

/** The record's address from the Enrollments list at `listHref`. */
export function recordFromEnrollments(leadId: string, listHref: string): string {
  const query = listHref.split("?")[1] ?? ""
  return `/staff/applicants/${leadId}?from=${encodeURIComponent(MARK + query)}`
}

/**
 * The list to go back to, read from the record's `from`; null when the record
 * was not opened from Enrollments. Only what the list itself reads survives,
 * so the link can lead nowhere but the Enrollments list. `money` is whether
 * the person may view payments.
 */
export function enrollmentsBackHref(from: string | string[] | undefined, money: boolean): string | null {
  const text = Array.isArray(from) ? from[0] : from
  if (!text?.startsWith(MARK)) return null
  const params = new URLSearchParams(text.slice(MARK.length))
  const year = parseYear(params.get("year") ?? undefined)
  if (year === undefined) return "/staff/enrollments"
  const { table, state } = parseEnrollments(params, money)
  return enrollmentsHref(table, year, { ...state, open: null }, params.has("rows") ? null : DEFAULT_ROWS)
}
