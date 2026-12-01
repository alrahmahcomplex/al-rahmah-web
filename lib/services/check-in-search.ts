import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import { parseAdmissionNumber } from "./leads"
import type { Result } from "./result"
import { SEARCH_QUERY_MAX, studentFilters } from "./staff-search"

// Home's check-in bar as you type (prototype TP1NeoihcdmrhDAmnuuPXY v1): the
// Admission form children still waiting for their visit whose name or
// Admission Number matches, read through check_in_waiting under leads.view.
// When none matches and the words are one applicant's full Admission
// Number, whether that applicant has already been checked in.

/**
 * The most rows one search returns; "Show N more" shows them all. More than
 * this many children waiting under the same words is past any school's
 * day: the head still counts them all, and more words narrow the list.
 */
export const CHECK_IN_SEARCH_ROWS = 200

export type WaitingChild = {
  leadId: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  /** The day the form was sent, YYYY-MM-DD in Tanzania. */
  sentOn: string
  /** The waiting children of the same form, this one included. */
  familyWaiting: number
}

/** An applicant whose visit is already recorded, found by their full Admission Number. */
export type CheckedIn = { leadId: string; studentName: string; visitDate: string }

/** A current student found by their full Admission Number: there is no visit to record, only their record to open (#581). */
export type FoundCurrentStudent = { leadId: string; studentName: string }

export type CheckInSearch = { count: number; rows: WaitingChild[]; checkedIn: CheckedIn | null; currentStudent: FoundCurrentStudent | null }

type WaitingRow = {
  lead_id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  sent_on: string
  family_waiting: number
}

/**
 * What the words ask for: one full Admission Number (ADMSN-00312, 00312,
 * "admsn 00312"), or the words for studentFilters, with an ADMSN- in front
 * of digits taken off so "ADMSN-312" finds ADMSN-00312 as "312" does.
 * A full number asks for that applicant alone, never for the numbers it
 * starts ("ADMSN-00031" is not ADMSN-00312).
 */
export function checkInQuery(query: string): { number: string } | { words: string } | null {
  const trimmed = query.trim().slice(0, SEARCH_QUERY_MAX)
  if (trimmed === "") return null
  const squeezed = /^admsn[\s-]*\d+$/i.test(trimmed) ? trimmed.replace(/^admsn[\s-]*/i, "") : trimmed
  const number = parseAdmissionNumber(squeezed)
  if (number) return { number }
  const words = squeezed
    .split(/[\s,]+/)
    .map((word) => word.replace(/^admsn-?(?=\d+$)/i, ""))
    .join(" ")
  return words.trim() === "" ? null : { words }
}

/**
 * The waiting Admission form children the words find, the most recently
 * sent form first and each form's children in its order, with how many
 * match. A refusal (no leads.view) is `forbidden`.
 */
export async function searchCheckIn(supabase: SupabaseClient, query: string): Promise<Result<CheckInSearch, "forbidden" | "unavailable">> {
  const asked = checkInQuery(query)
  if (!asked) return { ok: true, data: { count: 0, rows: [], checkedIn: null, currentStudent: null } }

  let select = supabase.rpc("check_in_waiting", undefined, { count: "exact" }).select("lead_id, admission_number, student_name, class_name, sent_at, sent_on, form_position, family_waiting")
  if ("number" in asked) select = select.eq("admission_number", asked.number)
  else {
    const filters = studentFilters(asked.words)
    if (!filters) return { ok: true, data: { count: 0, rows: [], checkedIn: null, currentStudent: null } }
    for (const filter of filters) select = select.or(filter)
  }
  const { data, count, error } = await select
    .order("sent_at", { ascending: false })
    .order("form_position")
    .order("lead_id")
    .limit(CHECK_IN_SEARCH_ROWS)
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not search the families waiting for their visit", error)
    return { ok: false, error: "unavailable" }
  }
  const rows = ((data ?? []) as WaitingRow[]).map(
    (row): WaitingChild => ({
      leadId: row.lead_id,
      admissionNumber: row.admission_number,
      studentName: row.student_name,
      className: row.class_name,
      sentOn: row.sent_on,
      familyWaiting: row.family_waiting,
    }),
  )
  if (rows.length > 0 || !("number" in asked)) return { ok: true, data: { count: count ?? rows.length, rows, checkedIn: null, currentStudent: null } }

  // Nothing waiting has this number: say so when its applicant's visit is
  // recorded. A lead declined before its visit has none (decline_lead).
  const lead = await supabase
    .from("leads")
    .select("id, student_name, visit_date, current_student")
    .eq("admission_number", asked.number)
    .maybeSingle<{ id: string; student_name: string; visit_date: string | null; current_student: boolean }>()
  if (lead.error) {
    console.error("Could not read an Admission Number's applicant", lead.error)
    return { ok: false, error: "unavailable" }
  }
  const checkedIn = lead.data && lead.data.visit_date !== null ? { leadId: lead.data.id, studentName: lead.data.student_name, visitDate: lead.data.visit_date } : null
  // A current student never visits: the answer names their record instead.
  const currentStudent = lead.data?.current_student ? { leadId: lead.data.id, studentName: lead.data.student_name } : null
  return { ok: true, data: { count: 0, rows: [], checkedIn: currentStudent ? null : checkedIn, currentStudent } }
}
