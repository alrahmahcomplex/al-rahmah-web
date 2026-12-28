import type { SupabaseClient } from "@supabase/supabase-js"

import { isClosed, type DayOrBoarding, type LeadClass, type LeadClosure, type LeadStatus, type SiblingFollowUp, type StudentGender } from "./leads"
import type { Result } from "./result"

// The Applicants screen's list: one enrollment year's applicants, all of
// them, so the screen can search, filter, sort and page them in the browser
// as staff type (prototype D7FoCbSoow7QWMMDAf1MVf v5, built like Interviews).
// Read on the caller's session, so row-level security decides what they see.
// Current students are not applicants and are left out (#581).

export type ApplicantListItem = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  dayOrBoarding: DayOrBoarding
  gender: StudentGender | null
  status: LeadStatus
  closure: LeadClosure | null
  // Declined, Inactive or Archived. A closed applicant stays on the list,
  // marked, as a closed interview does on Interviews.
  closed: boolean
  // When the application came in, an ISO timestamp.
  createdAt: string
  // The agent's or Promo code the application came with, as stored.
  referralCode: string | null
  importBatchId: string | null
  returningFamily: boolean
  initiallyDeclined: boolean
  // The parent or guardian on file; null unless the read asked for them.
  parent: ApplicantParent | null
}

// No WhatsApp number of its own means the same as the phone.
export type ApplicantParent = { name: string; phone: string; whatsapp: string | null }

// How a list is read: `parents` only for someone who may see them on the list
// (leads.export). A smaller `chunk` is for tests.
type ReadOptions = { parents?: boolean; chunk?: number }

type ApplicantRow = {
  id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  day_or_boarding: DayOrBoarding
  gender: StudentGender | null
  status: LeadStatus
  closure: LeadClosure | null
  created_at: string
  referral_code: string | null
  import_batch_id: string | null
  returning_family_joined: boolean
  returning_family_reapplied: boolean
  initially_declined: boolean
  guardian_contacts?: { full_name: string; phone: string; whatsapp: string | null } | null
}

const APPLICANT_COLUMNS = "id, admission_number, student_name, class_name, day_or_boarding, gender, status, closure, created_at, referral_code, import_batch_id, returning_family_joined, returning_family_reapplied, initially_declined"
const PARENT_COLUMNS = "guardian_contacts!guardian_contact_id (full_name, phone, whatsapp)"

// The API hands back at most 1,000 rows a request (supabase/config.toml,
// max_rows), so a year is read in chunks of that size.
export const APPLICANT_CHUNK = 1000

/** Every applicant of an enrollment year, the newest first. */
export async function listYearApplicants(
  supabase: SupabaseClient,
  enrollmentYear: number,
  options: ReadOptions = {},
): Promise<Result<ApplicantListItem[], "unavailable">> {
  return readApplicants(supabase, { enrollmentYear }, options)
}

/**
 * The applicants a link from elsewhere names, whatever their year: one
 * import's, or the ones a Reports count lists. The newest first.
 */
export async function listLinkedApplicants(
  supabase: SupabaseClient,
  named: { importBatchId: string } | { leadIds: readonly string[] },
  options: ReadOptions = {},
): Promise<Result<ApplicantListItem[], "unavailable">> {
  if ("importBatchId" in named) return readApplicants(supabase, { importBatchId: named.importBatchId }, options)
  const found: ApplicantListItem[] = []
  for (let at = 0; at < named.leadIds.length; at += 200) {
    const read = await readApplicants(supabase, { leadIds: named.leadIds.slice(at, at + 200) }, options)
    if (!read.ok) return read
    found.push(...read.data)
  }
  return { ok: true, data: found.sort((a, b) => (a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : a.createdAt < b.createdAt ? 1 : -1)) }
}

async function readApplicants(
  supabase: SupabaseClient,
  where: { enrollmentYear?: number; importBatchId?: string; leadIds?: readonly string[] },
  { parents = false, chunk = APPLICANT_CHUNK }: ReadOptions,
): Promise<Result<ApplicantListItem[], "unavailable">> {
  const rows: ApplicantRow[] = []
  const columns: string = parents ? `${APPLICANT_COLUMNS}, ${PARENT_COLUMNS}` : APPLICANT_COLUMNS
  for (let from = 0; ; from += chunk) {
    let query = supabase.from("leads").select(columns).eq("current_student", false)
    if (where.enrollmentYear !== undefined) query = query.eq("enrollment_year", where.enrollmentYear)
    if (where.importBatchId) query = query.eq("import_batch_id", where.importBatchId)
    if (where.leadIds) query = query.in("id", [...where.leadIds])
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + chunk - 1)
      .overrideTypes<ApplicantRow[], { merge: false }>()
    if (error) {
      console.error("Could not list applicants", error)
      return { ok: false, error: "unavailable" }
    }
    rows.push(...(data ?? []))
    if ((data ?? []).length < chunk) break
  }
  return {
    ok: true,
    data: rows.map((row) => ({
      id: row.id,
      admissionNumber: row.admission_number,
      studentName: row.student_name,
      className: row.class_name,
      dayOrBoarding: row.day_or_boarding,
      gender: row.gender,
      status: row.status,
      closure: row.closure,
      closed: isClosed(row),
      createdAt: row.created_at,
      referralCode: row.referral_code,
      importBatchId: row.import_batch_id,
      returningFamily: row.returning_family_joined || row.returning_family_reapplied,
      initiallyDeclined: row.initially_declined,
      parent: row.guardian_contacts ? { name: row.guardian_contacts.full_name, phone: row.guardian_contacts.phone, whatsapp: row.guardian_contacts.whatsapp } : null,
    })),
  }
}

/**
 * Each applicant's name, Admission Number and year, every year: what a search
 * from elsewhere (?q=) is matched against to pick the year it opens on.
 */
export async function listApplicantKeys(
  supabase: SupabaseClient,
): Promise<Result<{ studentName: string; admissionNumber: string; enrollmentYear: number }[], "unavailable">> {
  const keys: { studentName: string; admissionNumber: string; enrollmentYear: number }[] = []
  for (let from = 0; ; from += APPLICANT_CHUNK) {
    const { data, error } = await supabase
      .from("leads")
      .select("student_name, admission_number, enrollment_year")
      .eq("current_student", false)
      .order("id")
      .range(from, from + APPLICANT_CHUNK - 1)
      .overrideTypes<{ student_name: string; admission_number: string; enrollment_year: number }[], { merge: false }>()
    if (error) {
      console.error("Could not list applicants' names", error)
      return { ok: false, error: "unavailable" }
    }
    keys.push(...(data ?? []).map((row) => ({ studentName: row.student_name, admissionNumber: row.admission_number, enrollmentYear: row.enrollment_year })))
    if ((data ?? []).length < APPLICANT_CHUNK) break
  }
  return { ok: true, data: keys }
}

/**
 * The enrollment year that holds the applicants a link from elsewhere names:
 * one import's, or a Reports count's. The latest such year; null when none.
 */
export async function yearOfApplicants(
  supabase: SupabaseClient,
  named: { importBatchId?: string; leadIds?: readonly string[] },
): Promise<Result<number | null, "unavailable">> {
  let query = supabase.from("leads").select("enrollment_year").eq("current_student", false)
  if (named.importBatchId) query = query.eq("import_batch_id", named.importBatchId)
  else if (named.leadIds && named.leadIds.length > 0) query = query.in("id", named.leadIds.slice(0, 200))
  else return { ok: true, data: null }
  const { data, error } = await query.order("enrollment_year", { ascending: false }).limit(1).overrideTypes<{ enrollment_year: number }[], { merge: false }>()
  if (error) {
    console.error("Could not find the applicants' year", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: data?.[0]?.enrollment_year ?? null }
}

/** The applicants one Sibling follow-up count from Reports lists (#311), by id. */
export async function listSiblingFollowUpIds(supabase: SupabaseClient, kind: SiblingFollowUp): Promise<Result<string[], "unavailable">> {
  const ids: string[] = []
  for (let from = 0; ; from += APPLICANT_CHUNK) {
    const { data, error } = await supabase
      .rpc("leads_for_sibling_follow_up", { kind })
      .select("id")
      .order("id")
      .range(from, from + APPLICANT_CHUNK - 1)
    if (error) {
      console.error("Could not list a Sibling follow-up's applicants", error)
      return { ok: false, error: "unavailable" }
    }
    const found = (data ?? []) as unknown as { id: string }[]
    ids.push(...found.map((row) => row.id))
    if (found.length < APPLICANT_CHUNK) break
  }
  return { ok: true, data: ids }
}
