import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { DayOrBoarding, LeadClass, LeadClosure, LeadStatus, Relationship } from "./leads"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"
import { studentFilters } from "./staff-search"

// The re-application module: staff reading and reviewing Re-applications.
// The Admission form records them (record_re_application, through the
// admission-form service). Reads rely on row-level security, which shows them
// only to staff who may view leads; Mark reviewed is a database function that
// checks leads.edit itself.

export const RE_APPLICATIONS_PER_PAGE = 50

// The queue shows the unreviewed ones; Show reviewed, the reviewed ones.
export type ReApplicationFilter = "unreviewed" | "reviewed"

// The Admission form's field names, as re_applications.differing_fields holds
// them. `discount_code` differs when the form sent a code that is not the
// lead's Referral code (#84); `father_full_name` when it sent a father's name
// that is not the lead's, as the Father's name check compares them (#421).
export type ReApplicationField =
  | "student_name"
  | "father_full_name"
  | "class_name"
  | "enrollment_year"
  | "day_or_boarding"
  | "contact_name"
  | "relationship"
  | "relationship_description"
  | "phone"
  | "whatsapp"
  | "discount_code"

export type ReApplicationSummary = {
  id: string
  leadId: string
  // The lead's, as it stands now.
  admissionNumber: string
  studentName: string
  status: LeadStatus
  closure: LeadClosure | null
  receivedAt: string
  // What differed from the lead and its contact when it arrived.
  differingFields: ReApplicationField[]
  reviewedAt: string | null
  // The reviewer's name, looked up now. Null while unreviewed.
  reviewedBy: string | null
  // How the form found the lead: the parent's phone, or, for a current
  // student with no parent on file, the full name, class and year (#590).
  matchedBy: "phone" | "name"
  // The application Not this child made from this form, once it was used.
  notThisChild: { leadId: string; admissionNumber: string } | null
}

// What the family sent. The numbers as the database normalized them, and as
// the family typed them.
export type SubmittedDetails = {
  contactName: string
  relationship: Relationship
  relationshipDescription: string | null
  phone: string
  phoneAsSent: string
  // Null when none was sent, or it was the same as the phone.
  whatsapp: string | null
  // Null when none was sent.
  whatsappAsSent: string | null
  studentName: string
  className: LeadClass
  enrollmentYear: number
  dayOrBoarding: DayOrBoarding
  // The Discount code the form sent, normalized, recognised or not. Null when
  // it sent none. It never reaches the lead unless staff Apply it.
  discountCode: string | null
  // The father's full name the form built from his three names (#400). Null
  // from a form sent before it asked for them. It never reaches the lead
  // unless staff Apply it (#421).
  fatherFullName: string | null
}

export type ReApplication = ReApplicationSummary & {
  submitted: SubmittedDetails
  // The lead's Referral code as it stands now, which the Discount code sent is
  // compared with. Null when the lead has none.
  leadReferralCode: string | null
}

export type ReApplicationList = {
  reApplications: ReApplicationSummary[]
  total: number
  page: number
  pageCount: number
}

export type MarkReviewedError = "forbidden" | "not-found" | "no-change" | "unavailable"

export type NotThisChildError =
  | "forbidden"
  | "not-found"
  // The form was matched by the parent's phone, not by name.
  | "not-matched-by-name"
  | "already-used"
  // The student has a parent on file now: the form was taken as theirs.
  | "has-parent"
  // Another application already holds this child with the form's phone.
  | "duplicate"
  | "unavailable"

type Row = {
  id: string
  lead_id: string
  received_at: string
  differing_fields: ReApplicationField[]
  reviewed_at: string | null
  matched_by: "phone" | "name"
  not_this_child_lead_id: string | null
  lead: {
    admission_number: string
    student_name: string
    status: LeadStatus
    closure: LeadClosure | null
    referral_code: string | null
  }
}

type DetailRow = Row & {
  contact_name: string
  relationship: Relationship
  relationship_description: string | null
  phone: string
  phone_as_sent: string
  whatsapp: string | null
  whatsapp_as_sent: string | null
  student_name: string
  class_name: LeadClass
  enrollment_year: number
  day_or_boarding: DayOrBoarding
  discount_code: string | null
  father_full_name: string | null
}

// not_this_child_lead_id has no foreign key: a deleted student's id stays
// there pointing at nothing (#646), so its Admission Number is read apart.
const COLUMNS =
  "id, lead_id, received_at, differing_fields, reviewed_at, matched_by, not_this_child_lead_id, " +
  "lead:leads!re_applications_lead_id_fkey!inner(admission_number, student_name, status, closure, referral_code)"
const DETAIL_COLUMNS = `${COLUMNS}, contact_name, relationship, relationship_description, phone, phone_as_sent, whatsapp, whatsapp_as_sent, student_name, class_name, enrollment_year, day_or_boarding, discount_code, father_full_name`

// The reviewers' names, by re-application id.
async function reviewers(supabase: SupabaseClient, rows: Row[]): Promise<Result<Map<string, string>, "unavailable">> {
  const ids = rows.filter((row) => row.reviewed_at !== null).map((row) => row.id)
  const names = new Map<string, string>()
  if (ids.length === 0) return { ok: true, data: names }
  const { data, error } = await supabase.rpc("re_application_reviewers", { re_application_ids: ids })
  if (error) {
    console.error("Could not read who reviewed the re-applications", error)
    return { ok: false, error: "unavailable" }
  }
  for (const row of data as { re_application_id: string; reviewer_name: string }[]) {
    names.set(row.re_application_id, row.reviewer_name)
  }
  return { ok: true, data: names }
}

// The Admission Numbers of the applications forms were moved to, by lead id.
// A lead the reader can't see, or one deleted since, is left out.
async function newApplications(supabase: SupabaseClient, rows: Row[]): Promise<Result<Map<string, string>, "unavailable">> {
  const ids = [...new Set(rows.flatMap((row) => (row.not_this_child_lead_id ? [row.not_this_child_lead_id] : [])))]
  const numbers = new Map<string, string>()
  if (ids.length === 0) return { ok: true, data: numbers }
  const { data, error } = await supabase.from("leads").select("id, admission_number").in("id", ids)
  if (error) {
    console.error("Could not read the applications forms were moved to", error)
    return { ok: false, error: "unavailable" }
  }
  for (const row of data as { id: string; admission_number: string }[]) numbers.set(row.id, row.admission_number)
  return { ok: true, data: numbers }
}

type Lookups = { names: Map<string, string>; numbers: Map<string, string> }

async function lookups(supabase: SupabaseClient, rows: Row[]): Promise<Result<Lookups, "unavailable">> {
  const [names, numbers] = await Promise.all([reviewers(supabase, rows), newApplications(supabase, rows)])
  if (!names.ok) return names
  if (!numbers.ok) return numbers
  return { ok: true, data: { names: names.data, numbers: numbers.data } }
}

function toSummary(row: Row, { names, numbers }: Lookups): ReApplicationSummary {
  const newApplication = row.not_this_child_lead_id ? numbers.get(row.not_this_child_lead_id) : undefined
  return {
    id: row.id,
    leadId: row.lead_id,
    admissionNumber: row.lead.admission_number,
    studentName: row.lead.student_name,
    status: row.lead.status,
    closure: row.lead.closure,
    receivedAt: row.received_at,
    differingFields: row.differing_fields,
    reviewedAt: row.reviewed_at,
    reviewedBy: names.get(row.id) ?? null,
    matchedBy: row.matched_by,
    notThisChild:
      row.not_this_child_lead_id && newApplication ? { leadId: row.not_this_child_lead_id, admissionNumber: newApplication } : null,
  }
}

// One page of the queue. Unreviewed is oldest first, the order they are
// reviewed in; reviewed is the latest review first. Staff without leads.view
// read an empty list. `q` keeps the ones whose student's name or Admission
// Number it matches, as the top bar search matches them.
export async function listReApplications(
  supabase: SupabaseClient,
  search: { filter: ReApplicationFilter; q?: string; page: number },
): Promise<Result<ReApplicationList, "unavailable">> {
  const page = Number.isInteger(search.page) && search.page > 0 ? search.page : 1

  const filters = search.q?.trim() ? studentFilters(search.q) : []
  // Something was typed, but nothing a name or an Admission Number holds.
  if (!filters) return { ok: true, data: { reApplications: [], total: 0, page, pageCount: 1 } }

  const build = (head = false) => {
    let list = supabase.from("re_applications").select(COLUMNS, { count: "exact", head })
    for (const filter of filters) list = list.or(filter, { referencedTable: "lead" })
    if (search.filter === "reviewed") {
      return list.not("reviewed_at", "is", null).order("reviewed_at", { ascending: false }).order("id")
    }
    return list.is("reviewed_at", null).order("received_at", { ascending: true }).order("id")
  }

  const from = (page - 1) * RE_APPLICATIONS_PER_PAGE
  let { data, count, error } = await build()
    .range(from, from + RE_APPLICATIONS_PER_PAGE - 1)
    .overrideTypes<Row[], { merge: false }>()
  // PostgREST refuses a range past the last row. That page is empty, and a
  // count alone still says how many pages there are.
  if (error?.code === "PGRST103") {
    ;({ count, error } = await build(true))
    data = []
  }
  if (error) {
    console.error("Could not list re-applications", error)
    return { ok: false, error: "unavailable" }
  }

  const rows = data ?? []
  const found = await lookups(supabase, rows)
  if (!found.ok) return found

  const total = count ?? 0
  return {
    ok: true,
    data: {
      reApplications: rows.map((row) => toSummary(row, found.data)),
      total,
      page,
      pageCount: Math.max(1, Math.ceil(total / RE_APPLICATIONS_PER_PAGE)),
    },
  }
}

// Every re-application on a lead, newest first, reviewed or not.
export async function getLeadReApplications(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<ReApplicationSummary[], "unavailable">> {
  const { data, error } = await supabase
    .from("re_applications")
    .select(COLUMNS)
    .eq("lead_id", leadId)
    .order("received_at", { ascending: false })
    .order("id")
    .overrideTypes<Row[], { merge: false }>()
  if (error) {
    console.error("Could not read a lead's re-applications", error)
    return { ok: false, error: "unavailable" }
  }
  const rows = data ?? []
  const found = await lookups(supabase, rows)
  if (!found.ok) return found
  return { ok: true, data: rows.map((row) => toSummary(row, found.data)) }
}

// One re-application, with what the family sent.
export async function getReApplication(
  supabase: SupabaseClient,
  id: string,
): Promise<Result<ReApplication, "not-found" | "unavailable">> {
  const { data, error } = await supabase
    .from("re_applications")
    .select(DETAIL_COLUMNS)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<DetailRow, { merge: false }>()
  // A malformed id is no re-application at all.
  if (error?.code === "22P02") return { ok: false, error: "not-found" }
  if (error) {
    console.error("Could not read a re-application", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: false, error: "not-found" }

  const found = await lookups(supabase, [data])
  if (!found.ok) return found
  return {
    ok: true,
    data: {
      ...toSummary(data, found.data),
      submitted: {
        contactName: data.contact_name,
        relationship: data.relationship,
        relationshipDescription: data.relationship_description,
        phone: data.phone,
        phoneAsSent: data.phone_as_sent,
        whatsapp: data.whatsapp,
        whatsappAsSent: data.whatsapp_as_sent,
        studentName: data.student_name,
        className: data.class_name,
        enrollmentYear: data.enrollment_year,
        dayOrBoarding: data.day_or_boarding,
        discountCode: data.discount_code,
        fatherFullName: data.father_full_name,
      },
      leadReferralCode: data.lead.referral_code,
    },
  }
}

// Marks a re-application reviewed by the signed-in staff member, now. Needs
// leads.edit, and works on a closed lead too. Once only: a second mark is
// refused as `no-change`.
export async function markReApplicationReviewed(
  supabase: SupabaseClient,
  id: string,
): Promise<Result<null, MarkReviewedError> | NoAccess> {
  const { error } = await supabase.rpc("mark_re_application_reviewed", { re_application_id: id })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    // Refused by the function, or by the grant for visitors not signed in.
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
    if (error.message === "no_change") return { ok: false, error: "no-change" }
    console.error("Could not mark a re-application reviewed", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: null }
}

// Not this child (#590): the form was matched to a current student with no
// parent on file by name, class and year, and staff say it is another child.
// Makes the application the form would have made had no match happened,
// marks the re-application reviewed and records the new application on it.
// Needs leads.edit. Once only, and not once the student has a parent.
export async function notThisChild(
  supabase: SupabaseClient,
  id: string,
): Promise<Result<{ leadId: string; admissionNumber: string }, NotThisChildError> | NoAccess> {
  const { data, error } = await supabase.rpc("re_application_not_this_child", { re_application_id: id })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
    if (error.message === "not_matched_by_name") return { ok: false, error: "not-matched-by-name" }
    if (error.message === "already_used") return { ok: false, error: "already-used" }
    if (error.message === "has_parent") return { ok: false, error: "has-parent" }
    if (error.message === "duplicate") return { ok: false, error: "duplicate" }
    console.error("Could not make a new application from a re-application", error)
    return { ok: false, error: "unavailable" }
  }
  const made = data as { lead_id: string; admission_number: string }
  return { ok: true, data: { leadId: made.lead_id, admissionNumber: made.admission_number } }
}

export type ApplyParentError = "forbidden" | "not-found" | "not-this-child" | "has-parent" | "closed" | "unavailable"

// Apply on a current student with no parent on file (#590): the student gets
// the parent the form sent, name, phone, WhatsApp and relationship together,
// read from the re-application. A number a Family on file holds waits for
// staff to confirm the match, as for Add a parent. Needs leads.edit.
export async function applyReApplicationParent(
  supabase: SupabaseClient,
  id: string,
): Promise<Result<{ familyMatch: boolean }, ApplyParentError> | NoAccess> {
  const { data, error } = await supabase.rpc("apply_re_application_parent", { re_application_id: id })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
    if (error.message === "not_this_child") return { ok: false, error: "not-this-child" }
    if (error.message === "has_parent") return { ok: false, error: "has-parent" }
    if (error.message === "lead_closed") return { ok: false, error: "closed" }
    console.error("Could not give a current student the parent a re-application sent", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: { familyMatch: (data as { family_match?: boolean } | null)?.family_match === true } }
}
