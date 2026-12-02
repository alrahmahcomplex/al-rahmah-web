import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { defaultSeatsYear, tanzaniaToday } from "@/lib/school-calendar"
import {
  asksForFees,
  BAND_WORDS,
  asksForWaiting,
  codeStart,
  namedClasses,
  searchWords,
  splitYears,
  squeezedStart,
  wordsStart,
} from "@/lib/staff-search"

import { BAND_CLASSES, FEE_BANDS, listFeeSchedules, type DayAndBoarding, type FeeBand } from "./fees"
import type { InterviewResult } from "./interviews"
import { LEAD_CLASSES, type LeadClass, type LeadClosure, type LeadStatus } from "./leads"
import { agentSearchPatterns, type AgentStatus } from "./marketing-agents"
import { listPromoCodes, type PromoEffectiveState } from "./promo-codes"
import type { Result } from "./result"
import { getStaffAndRoles } from "./staff-admin"
import { getYearStreams, type StreamTakes } from "./streams"

// The top bar search across the staff app (prototype KiK2z8WYtqW3ujuhKijF5u
// v5): a few of the newest matches in each area the caller may open, and how
// many match there. Everything is read on the caller's session, so row-level
// security still decides what they see; the caller passes only the areas
// their permissions open (app/staff/_new-shell/search-actions.ts).

export const SEARCH_AREAS = ["applicants", "interviews", "follow-ups", "agents", "promo-codes", "fees", "seats", "roles"] as const
export type SearchArea = (typeof SEARCH_AREAS)[number]

/** The most rows an area returns; "Show N more" shows them all, and the page itself has the rest. */
export const SEARCH_AREA_ROWS = 10

// A name search reads at most this many of the newest matching students to
// find their follow-ups: their ids go in one request's address.
const FOLLOW_UP_CANDIDATES = 100

export type StudentHit = {
  leadId: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  enrollmentYear: number
  status: LeadStatus
  closure: LeadClosure | null
}

export type InterviewHit = {
  id: string
  serialNumber: number
  // The enrollment year the S/N was issued for.
  year: number
  result: InterviewResult | null
  score: number | null
  student: StudentHit
}

export type FollowUpHit = {
  // An open follow-up, or a reopened lead that waits for a follow-up date.
  kind: "follow_up" | "needs_date"
  // YYYY-MM-DD in Tanzania: the follow-up's day, or the reopening's approval.
  dueOn: string
  overdue: boolean
  note: string | null
  student: StudentHit
}

export type AgentHit = { id: string; name: string; code: string; phone: string | null; status: AgentStatus; switchedOff: boolean; leadCount: number }

export type PromoHit = { id: string; code: string; name: string; amount: number; state: PromoEffectiveState; studentCount: number }

export type FeeHit = { year: number; band: FeeBand; classes: readonly LeadClass[]; amounts: DayAndBoarding }

export type SeatHit = { year: number; className: LeadClass; streamId: string; label: string; takes: StreamTakes; seats: number; placed: number; waiting: number }

export type StaffHit =
  | { kind: "person"; id: string; name: string; email: string; roleId: string; roleName: string; active: boolean }
  | { kind: "role"; id: string; name: string; holders: number; retired: boolean }

export type AreaHits<T> = { count: number; rows: T[] }

export type StaffSearchResults = {
  applicants?: AreaHits<StudentHit>
  interviews?: AreaHits<InterviewHit>
  "follow-ups"?: AreaHits<FollowUpHit>
  agents?: AreaHits<AgentHit>
  "promo-codes"?: AreaHits<PromoHit>
  fees?: AreaHits<FeeHit>
  seats?: AreaHits<SeatHit>
  roles?: AreaHits<StaffHit>
}

/** The longest query searched; anything longer is cut. */
export const SEARCH_QUERY_MAX = 100

const LEAD_COLUMNS = "id, admission_number, student_name, class_name, enrollment_year, status, closure"

type LeadRow = {
  id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  enrollment_year: number
  status: LeadStatus
  closure: LeadClosure | null
}

const studentOf = (row: LeadRow): StudentHit => ({
  leadId: row.id,
  admissionNumber: row.admission_number,
  studentName: row.student_name,
  className: row.class_name,
  enrollmentYear: row.enrollment_year,
  status: row.status,
  closure: row.closure,
})

// A word (filterWord) as a regular expression taking every character
// literally: of what it may hold, only the dot means something there, and a
// bracket keeps it a dot without a backslash, which PostgREST would read.
// Not LIKE: PostgREST turns * into a wildcard there, with no way to escape it.
const literal = (word: string) => word.replaceAll(".", "[.]")

// Only characters a name or an Admission Number holds, so nothing typed can
// act as a filter character inside PostgREST's or=().
const filterWord = (word: string) => word.replace(/[^\p{L}\p{N}'.-]/gu, "")

/**
 * The student filters, one or=() per word typed, all of which must hold:
 * the word starts a part of the name (any order), or, as digits, starts the
 * Admission Number's number ("135" finds ADMSN-00135), or, with letters, is
 * part of the Admission Number as typed. Null when nothing typed can match.
 */
export function studentFilters(query: string): string[] | null {
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .map(filterWord)
    .filter(Boolean)
  if (words.length === 0) return null
  return words.map((word) => {
    const name = `student_name_key.imatch."(^| )${literal(word)}"`
    const digits = word.replace(/\D/g, "").replace(/^0+/, "")
    if (/^\d+$/.test(word)) return digits ? `${name},admission_number.imatch."^ADMSN-0*${digits}"` : name
    return /\d/.test(word) ? `${name},admission_number.imatch."${literal(word)}"` : name
  })
}

type Reads = { supabase: SupabaseClient; query: string; filters: string[] | null; today: string; managedRoles: readonly string[] | "all" }

async function searchApplicants({ supabase, filters }: Reads): Promise<AreaHits<StudentHit> | null> {
  if (!filters) return { count: 0, rows: [] }
  let select = supabase.from("leads").select(LEAD_COLUMNS, { count: "exact" })
  for (const filter of filters) select = select.or(filter)
  const { data, count, error } = await select
    .order("enrollment_year", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .limit(SEARCH_AREA_ROWS)
    .overrideTypes<LeadRow[], { merge: false }>()
  if (error) {
    console.error("Could not search the applicants", error)
    return null
  }
  return { count: count ?? 0, rows: (data ?? []).map(studentOf) }
}

type InterviewRow = {
  id: string
  serial_number: number
  serial_year: number
  result: InterviewResult | null
  score: number | string | null
  lead: LeadRow
}

async function searchInterviews({ supabase, filters }: Reads): Promise<AreaHits<InterviewHit> | null> {
  if (!filters) return { count: 0, rows: [] }
  let select = supabase.from("interviews").select(`id, serial_number, serial_year, result, score, lead:leads!inner(${LEAD_COLUMNS})`, { count: "exact" })
  for (const filter of filters) select = select.or(filter, { referencedTable: "lead" })
  const { data, count, error } = await select
    .order("serial_year", { ascending: false })
    .order("serial_number", { ascending: false })
    .limit(SEARCH_AREA_ROWS)
    .overrideTypes<InterviewRow[], { merge: false }>()
  if (error) {
    console.error("Could not search the interviews", error)
    return null
  }
  return {
    count: count ?? 0,
    rows: (data ?? []).map((row) => ({
      id: row.id,
      serialNumber: row.serial_number,
      year: row.serial_year,
      result: row.result,
      score: row.score === null ? null : Number(row.score),
      student: studentOf(row.lead),
    })),
  }
}

// The follow-ups of the newest matching students: their open follow-ups, and
// the reopened ones waiting for a date, as the Follow-ups page lists them.
async function searchFollowUps({ supabase, filters, today }: Reads): Promise<AreaHits<FollowUpHit> | null> {
  if (!filters) return { count: 0, rows: [] }
  let select = supabase.from("leads").select(LEAD_COLUMNS)
  for (const filter of filters) select = select.or(filter)
  const candidates = await select
    .is("closure", null)
    // A current student has no follow-ups, and hundreds of them would push
    // the applicants out of this window (#581).
    .eq("current_student", false)
    .in("status", ["Applied", "Visited", "Interviewed"])
    .order("enrollment_year", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .limit(FOLLOW_UP_CANDIDATES)
    .overrideTypes<LeadRow[], { merge: false }>()
  if (candidates.error) {
    console.error("Could not search the follow-ups", candidates.error)
    return null
  }
  const leads = candidates.data ?? []
  if (leads.length === 0) return { count: 0, rows: [] }
  const ids = leads.map((lead) => lead.id)
  const [open, needed] = await Promise.all([
    supabase.rpc("open_follow_ups").in("lead_id", ids),
    supabase.rpc("follow_up_date_needed").in("lead_id", ids),
  ])
  const error = open.error ?? needed.error
  if (error) {
    console.error("Could not search the follow-ups", error)
    return null
  }
  const byLead = new Map(leads.map((lead) => [lead.id, studentOf(lead)]))
  const hits: FollowUpHit[] = [
    ...((open.data ?? []) as { lead_id: string; due_on: string; note: string | null }[]).map((row) => ({
      kind: "follow_up" as const,
      dueOn: row.due_on,
      overdue: row.due_on < today,
      note: row.note,
      student: byLead.get(row.lead_id)!,
    })),
    ...((needed.data ?? []) as { lead_id: string; approved_at: string }[]).map((row) => {
      return { kind: "needs_date" as const, dueOn: tanzaniaToday(new Date(row.approved_at)), overdue: true, note: null, student: byLead.get(row.lead_id)! }
    }),
  ].filter((hit) => hit.student)
  // The newest Enrollment year first, then the most overdue.
  hits.sort((a, b) => b.student.enrollmentYear - a.student.enrollmentYear || a.dueOn.localeCompare(b.dueOn))
  return { count: hits.length, rows: hits.slice(0, SEARCH_AREA_ROWS) }
}

type AgentRow = { id: string; full_name: string; code: string; phone: string | null; status: AgentStatus; switched_off_at: string | null; lead_count: number }

// As the Marketing Agents page searches (agentSearchPatterns), so "Open in
// Marketing Agents" lists the same agents. Retired records stay on that
// page's Retired filter.
async function searchAgents({ supabase, query }: Reads): Promise<AreaHits<AgentHit> | null> {
  const patterns = agentSearchPatterns(query)
  if (patterns.length === 0) return { count: 0, rows: [] }
  const { data, count, error } = await supabase
    .from("marketing_agents")
    .select("id, full_name, code, phone, status, switched_off_at, lead_count", { count: "exact" })
    .is("retired_at", null)
    .or(patterns.map((pattern) => `search_text.ilike."*${pattern}*"`).join(","))
    .order("registered_at", { ascending: false })
    .order("id")
    .limit(SEARCH_AREA_ROWS)
    .overrideTypes<AgentRow[], { merge: false }>()
  if (error) {
    console.error("Could not search the Marketing Agents", error)
    return null
  }
  return {
    count: count ?? 0,
    rows: (data ?? []).map((row) => ({
      id: row.id,
      name: row.full_name,
      code: row.code,
      phone: row.phone,
      status: row.status,
      switchedOff: row.switched_off_at !== null,
      leadCount: row.lead_count,
    })),
  }
}

const hitsOf = <T>(rows: T[]): AreaHits<T> => ({ count: rows.length, rows: rows.slice(0, SEARCH_AREA_ROWS) })

async function searchPromoCodes({ supabase, query }: Reads): Promise<AreaHits<PromoHit> | null> {
  const words = searchWords(query)
  if (words.length === 0) return { count: 0, rows: [] }
  const codes = await listPromoCodes(supabase)
  if (!codes.ok) return codes.error === "forbidden" ? { count: 0, rows: [] } : null
  return hitsOf(
    codes.data
      .filter((promo) => codeStart(promo.code, query) || wordsStart(promo.name, words))
      .map((promo) => ({ id: promo.id, code: promo.code, name: promo.name, amount: promo.amount, state: promo.effectiveState, studentCount: promo.studentCount })),
  )
}

/**
 * Which bands of a year's Fee schedule the words ask for: a class in the
 * band, the band's name, the year alone, or fees in general ("fee",
 * "deposit"). A year typed keeps only that year.
 */
export function feeBandsAsked(year: number, words: readonly string[]): FeeBand[] {
  const { years, rest } = splitYears(words)
  if (years.length > 0 && !years.includes(year)) return []
  const classes = namedClasses(LEAD_CLASSES, rest)
  return FEE_BANDS.filter(
    (band) =>
      (rest.length === 0 && years.length > 0) ||
      asksForFees(rest) ||
      BAND_CLASSES[band].some((each) => classes.includes(each)) ||
      (rest.length > 0 && wordsStart(BAND_WORDS[band], rest)),
  )
}

async function searchFees({ supabase, query }: Reads): Promise<AreaHits<FeeHit> | null> {
  const words = searchWords(query)
  if (words.length === 0) return { count: 0, rows: [] }
  const schedules = await listFeeSchedules(supabase)
  if (!schedules.ok) return null
  // listFeeSchedules gives the newest year first.
  return hitsOf(
    schedules.data.flatMap((schedule) =>
      feeBandsAsked(schedule.year, words).map((band) => ({ year: schedule.year, band, classes: BAND_CLASSES[band], amounts: schedule.bands[band] })),
    ),
  )
}

// Streams are counted from the year the Seats page opens on; earlier years are history.
async function searchSeats({ supabase, query, today }: Reads): Promise<AreaHits<SeatHit> | null> {
  const words = searchWords(query)
  const { years: typedYears, rest } = splitYears(words)
  const classes = namedClasses(LEAD_CLASSES, rest)
  const waiting = asksForWaiting(rest)
  const typed = rest.join(" ")
  // A stream ("Form 1 A") starts with its class. Words that name no class,
  // stream, waiting list or year (a student's name) read nothing here.
  const mayName = classes.length > 0 || waiting || (rest.length === 0 && typedYears.length > 0) || LEAD_CLASSES.some((each) => squeezedStart(typed, each))
  if (!mayName) return { count: 0, rows: [] }
  const schedules = await listFeeSchedules(supabase)
  if (!schedules.ok) return null
  const all = schedules.data.map((schedule) => schedule.year)
  const from = defaultSeatsYear(all, today)
  const years = all.filter((year) => from !== null && year >= from && (typedYears.length === 0 || typedYears.includes(year)))
  const reads = await Promise.all(years.map((year) => getYearStreams(supabase, year)))
  const hits: SeatHit[] = []
  for (const read of reads) {
    if (!read.ok) return null
    for (const each of read.data.classes) {
      const streams = each.streams.filter(
        (stream) => stream.label !== "" && squeezedStart(`${each.className} ${stream.label}`, typed) && typed.replace(/\s/g, "").length > each.className.replace(/\s/g, "").length,
      )
      const asked = streams.length > 0 || classes.includes(each.className) || (waiting && each.waiting.length > 0) || (rest.length === 0 && typedYears.length > 0)
      if (!asked) continue
      for (const stream of streams.length > 0 ? streams : each.streams) {
        hits.push({
          year: read.data.year,
          className: each.className,
          streamId: stream.id,
          label: stream.label,
          takes: stream.takes,
          seats: stream.seats,
          placed: stream.placed,
          waiting: each.waiting.length,
        })
      }
    }
  }
  hits.sort((a, b) => b.year - a.year)
  return hitsOf(hits)
}

// The people in the roles the caller manages, by name or email, then the
// roles by name. Row-level security also returns the caller's own record,
// which Staff and roles shows only in a role they manage, so it is left out
// elsewhere.
async function searchStaffAndRoles({ supabase, query, managedRoles }: Reads): Promise<AreaHits<StaffHit> | null> {
  const words = searchWords(query)
  if (words.length === 0) return { count: 0, rows: [] }
  const overview = await getStaffAndRoles(supabase)
  if (!overview.ok) return null
  const typed = query.trim().toLowerCase()
  const roleName = new Map(overview.data.roles.map((role) => [role.id, role.name]))
  const people: StaffHit[] = overview.data.staff
    .filter((person) => managedRoles === "all" || managedRoles.includes(person.roleId))
    .filter((person) => wordsStart(person.name, words) || person.email.toLowerCase().startsWith(typed))
    .map((person) => ({ kind: "person", id: person.id, name: person.name, email: person.email, roleId: person.roleId, roleName: roleName.get(person.roleId) ?? "", active: person.active }))
  const roles: StaffHit[] = overview.data.roles
    .filter((role) => wordsStart(role.name, words))
    .map((role) => ({ kind: "role", id: role.id, name: role.name, holders: role.activeHolders, retired: role.retired }))
  return hitsOf([...people, ...roles])
}

const READERS: { [A in SearchArea]: (reads: Reads) => Promise<StaffSearchResults[A] | null> } = {
  applicants: searchApplicants,
  interviews: searchInterviews,
  "follow-ups": searchFollowUps,
  agents: searchAgents,
  "promo-codes": searchPromoCodes,
  fees: searchFees,
  seats: searchSeats,
  roles: searchStaffAndRoles,
}

/**
 * Searches each of `areas` for the query. An area that can't be read is
 * left out of the results rather than failing the others; when every area
 * asked for fails, the search is unavailable. `today` is Tanzania's date;
 * `managedRoles` the roles whose people the caller manages ("all" for the
 * Super Admin), the people Staff and roles lists.
 */
export async function searchStaffApp(
  supabase: SupabaseClient,
  query: string,
  { areas, today, managedRoles = [] }: { areas: readonly SearchArea[]; today: string; managedRoles?: readonly string[] | "all" },
): Promise<Result<StaffSearchResults, "unavailable">> {
  const trimmed = query.trim().slice(0, SEARCH_QUERY_MAX)
  if (trimmed === "" || areas.length === 0) return { ok: true, data: {} }
  const reads: Reads = { supabase, query: trimmed, filters: studentFilters(trimmed), today, managedRoles }
  const wanted = SEARCH_AREAS.filter((area) => areas.includes(area))
  const found = await Promise.all(wanted.map((area) => READERS[area](reads)))
  if (found.every((hits) => hits === null)) return { ok: false, error: "unavailable" }
  const results: StaffSearchResults = {}
  wanted.forEach((area, i) => {
    if (found[i] !== null) Object.assign(results, { [area]: found[i] })
  })
  return { ok: true, data: results }
}
