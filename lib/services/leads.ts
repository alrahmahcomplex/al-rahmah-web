import type { SupabaseClient } from "@supabase/supabase-js"

import type { LastNameFrom, StudentNameParts } from "@/lib/names"

import type { Result } from "./result"
import type { SiblingBasis } from "./sibling-groups"
import { noAccess, type NoAccess } from "./no-access"

// The lead module: every read and write of leads and their parent/guardian
// contacts goes through here. Writes are database functions that check the
// permission themselves; this file turns their answers into a Result.

export const LEAD_CLASSES = [
  "DAY CARE",
  "KG 1",
  "KG 2",
  "STD 1",
  "STD 2",
  "STD 3",
  "STD 4",
  "STD 5",
  "STD 6",
  "STD 7",
  "FORM 1",
  "FORM 2",
  "FORM 3",
  "FORM 4",
] as const
export type LeadClass = (typeof LEAD_CLASSES)[number]

export const RELATIONSHIPS = ["Mother", "Father", "Guardian", "Other"] as const
export type Relationship = (typeof RELATIONSHIPS)[number]

export const DAY_OR_BOARDING = ["Day", "Boarding"] as const
export type DayOrBoarding = (typeof DAY_OR_BOARDING)[number]

export const STUDENT_GENDERS = ["Boy", "Girl"] as const
export type StudentGender = (typeof STUDENT_GENDERS)[number]

export type LeadStatus = "Applied" | "Visited" | "Interviewed" | "Enrolled" | "Declined"
export type LeadClosure = "Inactive" | "Archived"

export type NewContact = {
  fullName: string
  relationship: Relationship
  // Required when the relationship is Other.
  relationshipDescription?: string
  phone: string
  whatsapp?: string
}

export type NewStudent = {
  fullName: string
  className: LeadClass
  enrollmentYear: number
  dayOrBoarding: DayOrBoarding
  // Boy or girl (#449). Left out by a form that does not ask it yet; the
  // lead then has no answer until staff add one.
  gender?: StudentGender
}

export type CreateLeadInput = {
  // An existing contact, optionally with the numbers staff typed for it at the
  // front desk: the duplicate check covers those as well as the stored ones.
  guardian: { contactId: string; alsoCheckPhones?: string[] } | { contact: NewContact }
  student: NewStudent
  start: { kind: "walk-in"; visitDate: string } | { kind: "admission-form" }
}

// The form field a refusal is about, named the way the screens name them.
export type InvalidField =
  | "start"
  | "contact"
  | "contact_name"
  | "relationship"
  | "relationship_description"
  | "phone"
  | "whatsapp"
  | "student_name"
  | "class_name"
  | "enrollment_year"
  | "day_or_boarding"
  | "visit_date"

export type ExistingLead = {
  id: string
  admissionNumber: string
  status: LeadStatus
  closure: LeadClosure | null
}

export type CreateLeadError =
  | { kind: "duplicate"; lead: ExistingLead }
  | { kind: "forbidden" }
  | { kind: "invalid"; field: InvalidField | null }
  | { kind: "unavailable" }

export type CreatedLead = { leadId: string; admissionNumber: string }

type CreateLeadRow =
  | { result: "created"; lead_id: string; admission_number: string }
  | { result: "duplicate"; lead_id: string; admission_number: string; status: LeadStatus; closure: LeadClosure | null }

export function invalidFieldOf(details: string | null | undefined): InvalidField | null {
  try {
    const parsed = details ? (JSON.parse(details) as { field?: InvalidField }) : {}
    return parsed.field ?? null
  } catch {
    return null
  }
}

// Creates a lead. A student who is already on file, under any status or
// closure mark, comes back as `duplicate` with the lead that matches, so the
// caller decides what that means: the front desk shows it, and the Admission
// form records a re-application.
export async function createLead(
  supabase: SupabaseClient,
  input: CreateLeadInput,
): Promise<Result<CreatedLead, CreateLeadError>> {
  const { guardian, student, start } = input
  const { data, error } = await supabase.rpc("create_lead", {
    start_kind: start.kind === "walk-in" ? "walk_in" : "admission_form",
    existing_contact_id: "contactId" in guardian ? guardian.contactId : null,
    new_contact:
      "contact" in guardian
        ? {
            full_name: guardian.contact.fullName,
            relationship: guardian.contact.relationship,
            relationship_description: guardian.contact.relationshipDescription ?? null,
            phone: guardian.contact.phone,
            whatsapp: guardian.contact.whatsapp ?? null,
          }
        : null,
    student_details: {
      full_name: student.fullName,
      class_name: student.className,
      enrollment_year: student.enrollmentYear,
      day_or_boarding: student.dayOrBoarding,
      ...(student.gender ? { gender: student.gender } : {}),
    },
    visited_on: start.kind === "walk-in" ? start.visitDate : null,
    // Sent only when given, so every other call still matches the function
    // signature a database without this argument has.
    ...("contactId" in guardian && guardian.alsoCheckPhones ? { also_check_phones: guardian.alsoCheckPhones } : {}),
  })

  if (error) {
    if (error.message === "not_permitted") return { ok: false, error: { kind: "forbidden" } }
    if (error.message === "invalid") {
      return { ok: false, error: { kind: "invalid", field: invalidFieldOf(error.details) } }
    }
    console.error("Could not create a lead", error)
    return { ok: false, error: { kind: "unavailable" } }
  }

  const row = data as CreateLeadRow
  if (row.result === "duplicate") {
    return {
      ok: false,
      error: {
        kind: "duplicate",
        lead: {
          id: row.lead_id,
          admissionNumber: row.admission_number,
          status: row.status,
          closure: row.closure,
        },
      },
    }
  }
  return { ok: true, data: { leadId: row.lead_id, admissionNumber: row.admission_number } }
}

// The staff New Student form (#304): 1 to 8 students in one save, all or
// nothing. Students and people are numbered from 1 in the order given, and
// every refusal, question and duplicate names the number it is about.

export const MAX_STUDENTS_PER_FORM = 8

// An adult on the form: a person on file that staff confirmed is the same
// person (the stored details are kept), or a new one. A new person's name is
// three parts, all required, stored in capitals (#400). All three may be left
// out when a student says the father is the custodian: the person then takes
// that father's full name.
export type RegistrationPerson =
  | { contactId: string; alsoCheckPhones?: string[] }
  | { firstName?: string; middleName?: string; lastName?: string; phone: string; whatsapp?: string }

export type RegistrationStudent = {
  // The student's own name and the father's three names, all required and
  // stored in capitals (#400). The student's full name is firstName,
  // fatherFirst and fatherLast; the father's full name is all three of his.
  firstName: string
  fatherFirst: string
  fatherMiddle: string
  fatherLast: string
  // Which of the father's names is the student's last name (#511). Left out, his last name.
  lastNameFrom?: LastNameFrom
  className: LeadClass
  enrollmentYear: number
  dayOrBoarding: DayOrBoarding
  // Boy or girl (#449). At check-in, left out keeps the family's answer.
  gender?: StudentGender
  // The custodian, by person number, and who they are to this child. With
  // `father`, the father is the main custodian: the relationship is Father.
  custodian:
    | { person: number; father: true }
    | { person: number; relationship: Relationship; relationshipDescription?: string }
  broughtBy?: { name: string; phone?: string; relationship?: string }
  // Asked from STD 2 up. `country` is required for a school Outside Tanzania, and refused for any other (#511).
  previousSchool?: { name: string; type: "private" | "public"; region: string; country?: string } | { notKnown: true }
  siblingOf?: { student: number } | { leadId: string }
  // The answer to a `same-father` question: these fathers' names match, but
  // the children are not siblings.
  notASibling?: boolean
  // Answers to the other questions.
  siblingFatherFullName?: string
  nameAnswer?: { answer: "typo"; spelling: string } | { answer: "different" }
  // A Sibling request for the Admissions Manager when the names differ: what
  // proof the family will bring.
  requestNote?: string
  requestId?: string
}

export type RegisterStudentsInput = {
  visitDate: string
  people: RegistrationPerson[]
  students: RegistrationStudent[]
}

// The sibling a question is about: another student on this form, by number,
// or a lead on file.
export type QuestionSibling = { siblingStudent: number } | { siblingLeadId: string }

// What staff must answer before anything is saved.
export type RegistrationQuestion =
  // The two fathers' names are the same and this student has no sibling
  // choice: "Sibling of [X]?". Answer with siblingOf or notASibling.
  | { kind: "same-father"; student: number; otherStudent: number }
  | { kind: "same-father"; student: number; otherLeadId: string; otherAdmissionNumber: string }
  // A child in a school the caller may not see (school split part 6c): by
  // name and class only.
  | { kind: "same-father"; student: number; otherLeadId: string; otherHidden: { studentName: string; className: LeadClass } }
  // The names are close: one name with a typing mistake, or two names?
  | ({ kind: "name"; student: number; fatherFullName: string; siblingFatherFullName: string } & QuestionSibling)
  // The on-file sibling's father's name was never confirmed: ask for it.
  | { kind: "sibling-father-name"; student: number; siblingLeadId: string }
  // The names differ: a note for the Sibling request, or Not a sibling.
  | ({ kind: "request-note"; student: number } & QuestionSibling)

export type RegisteredStudent = {
  student: number
  leadId: string
  admissionNumber: string
  sibling: { basis: SiblingBasis; groupId: string; requestId: string | null } | null
}

export type RegisterStudentsOutcome =
  | { kind: "created"; students: RegisteredStudent[] }
  | { kind: "questions"; questions: RegistrationQuestion[] }

export type RegistrationInvalidField =
  | InvalidField
  | "students"
  | "people"
  | "person"
  | "student"
  | "also_check_phones"
  | "first_name"
  | "father_first"
  | "father_middle"
  | "father_last"
  | "father_full_name"
  | "contact_first_name"
  | "contact_middle_name"
  | "contact_last_name"
  | "custodian"
  | "brought_by"
  | "gender"
  | "brought_by_name"
  | "brought_by_phone"
  | "brought_by_relationship"
  | "previous_school"
  | "previous_school_name"
  | "previous_school_type"
  | "previous_school_region"
  | "previous_school_country"
  | "last_name_from"
  | "sibling_of"
  | "sibling_father_full_name"
  | "answer"
  | "spelling"
  | "request_note"
  | "request_id"
  | "family_match"

export type RegisterStudentsError =
  | { kind: "duplicate"; duplicates: (ExistingLead & { student: number })[] }
  // A sibling answer about `student` would change the father's name of a
  // brother or sister in a school the caller may not see (school split).
  | { kind: "other-school-name"; student: number }
  | { kind: "forbidden" }
  // `student` or `person` names who it is about; `reason` says more for some
  // fields (`too_many`, `repeated_on_form`, `unused`, `not_found`,
  // `father_names_differ`, `merge_needs_match`, `refused_request`, `one_name`
  // for brought_by_name, `name_parts` for a one-box contact_name).
  | { kind: "invalid"; field: RegistrationInvalidField | null; student?: number; person?: number; reason?: string }
  // An on-file sibling is Declined or has a closure mark.
  | { kind: "lead-closed"; student?: number }
  | { kind: "unavailable" }

type RegisterRow =
  | {
      result: "created"
      students: {
        student: number
        lead_id: string
        admission_number: string
        sibling: { basis: SiblingBasis; group_id: string; request_id: string | null } | null
      }[]
    }
  | {
      result: "duplicate"
      duplicates: { student: number; lead_id: string; admission_number: string; status: LeadStatus; closure: LeadClosure | null }[]
    }
  | { result: "questions"; questions: Record<string, unknown>[] }

function detailOf(details: string | null | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = details ? JSON.parse(details) : {}
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const numberOrUndefined = (value: unknown) => (typeof value === "number" ? value : undefined)

// A no_access refusal about one student's sibling answer: save_sibling_choice
// adds the student's number. One without a number is about the form itself.
// The only no_access with a number is link_sibling_locked refusing to ask
// for or rewrite a hidden sibling's father's name, so this is the name
// refusal; a new no_access that carries a number needs its own kind.
function otherSchoolName(error: { details?: string | null } | null): { ok: false; error: { kind: "other-school-name"; student: number } } | null {
  const student = numberOrUndefined(detailOf(error?.details)?.student)
  return student === undefined ? null : { ok: false, error: { kind: "other-school-name", student } }
}

function questionOf(row: Record<string, unknown>): RegistrationQuestion {
  const student = row.student as number
  const sibling: QuestionSibling =
    typeof row.sibling_student === "number" ? { siblingStudent: row.sibling_student } : { siblingLeadId: row.sibling_lead_id as string }
  switch (row.question) {
    case "same_father":
      return typeof row.other_student === "number"
        ? { kind: "same-father", student, otherStudent: row.other_student }
        : row.other_hidden === true
          ? {
              kind: "same-father",
              student,
              otherLeadId: row.other_lead_id as string,
              otherHidden: { studentName: row.other_student_name as string, className: row.other_class_name as LeadClass },
            }
          : {
              kind: "same-father",
              student,
              otherLeadId: row.other_lead_id as string,
              otherAdmissionNumber: row.other_admission_number as string,
            }
    case "name":
      return {
        kind: "name",
        student,
        fatherFullName: row.father_full_name as string,
        siblingFatherFullName: row.sibling_father_full_name as string,
        ...sibling,
      }
    case "sibling_father_name":
      return { kind: "sibling-father-name", student, siblingLeadId: row.sibling_lead_id as string }
    default:
      return { kind: "request-note", student, ...sibling }
  }
}

function personPayload(person: RegistrationPerson) {
  if ("contactId" in person) return { contact_id: person.contactId, also_check_phones: person.alsoCheckPhones ?? null }
  return {
    first_name: person.firstName ?? null,
    middle_name: person.middleName ?? null,
    last_name: person.lastName ?? null,
    phone: person.phone,
    whatsapp: person.whatsapp ?? null,
  }
}

function studentPayload(student: RegistrationStudent) {
  const { custodian, previousSchool, siblingOf, nameAnswer } = student
  return {
    first_name: student.firstName,
    father_first: student.fatherFirst,
    father_middle: student.fatherMiddle,
    father_last: student.fatherLast,
    ...(student.lastNameFrom ? { last_name_from: student.lastNameFrom } : {}),
    class_name: student.className,
    enrollment_year: student.enrollmentYear,
    day_or_boarding: student.dayOrBoarding,
    ...(student.gender ? { gender: student.gender } : {}),
    custodian:
      "father" in custodian
        ? { person: custodian.person, father: true }
        : {
            person: custodian.person,
            relationship: custodian.relationship,
            relationship_description: custodian.relationshipDescription ?? null,
          },
    brought_by: student.broughtBy
      ? { name: student.broughtBy.name, phone: student.broughtBy.phone ?? null, relationship: student.broughtBy.relationship ?? null }
      : null,
    previous_school: !previousSchool
      ? null
      : "notKnown" in previousSchool
        ? { not_known: true }
        : { name: previousSchool.name, type: previousSchool.type, region: previousSchool.region, ...(previousSchool.country ? { country: previousSchool.country } : {}) },
    sibling_of: !siblingOf ? null : "student" in siblingOf ? { student: siblingOf.student } : { lead_id: siblingOf.leadId },
    not_a_sibling: student.notASibling ?? false,
    sibling_father_full_name: student.siblingFatherFullName ?? null,
    name_answer: !nameAnswer
      ? null
      : nameAnswer.answer === "typo"
        ? { answer: "typo", spelling: nameAnswer.spelling }
        : { answer: "different" },
    request_note: student.requestNote ?? null,
    request_id: student.requestId ?? null,
  }
}

// Saves a whole New Student form in one transaction: every student, or
// none. Needs leads.create and visits.record, and leads.edit when a student
// is "Sibling of" someone. Staff-confirmed people are kept as stored. A
// student on file already comes back as `duplicate`, and questions come
// back before anything is saved; send the form again with the answers. The
// database decides every sibling link, full payer and Sibling 10%.
export async function registerStudents(
  supabase: SupabaseClient,
  input: RegisterStudentsInput,
): Promise<Result<RegisterStudentsOutcome, RegisterStudentsError> | NoAccess> {
  const args = {
    visited_on: input.visitDate,
    people: input.people.map(personPayload),
    students: input.students.map(studentPayload),
  }

  // A sibling's Family that another save changed while this one took its
  // locks refuses with 40001 and saves nothing: try again.
  let attempt = 0
  for (;;) {
    attempt += 1
    const { data, error } = await supabase.rpc("register_students", args)
    // A sibling on file in a school the caller may not see.
    const denied = noAccess(error)
    if (denied) return otherSchoolName(error) ?? denied
    if (error) {
      if (error.code === "40001" && attempt < 3) continue
      const detail = detailOf(error.details)
      const student = numberOrUndefined(detail.student)
      if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: { kind: "forbidden" } }
      if (error.message === "lead_closed") return { ok: false, error: { kind: "lead-closed", student } }
      if (error.message === "invalid" || error.message === "not_found" || error.code === "22P02") {
        return {
          ok: false,
          error: {
            kind: "invalid",
            field: typeof detail.field === "string" ? (detail.field as RegistrationInvalidField) : error.message === "not_found" ? "sibling_of" : null,
            student,
            person: numberOrUndefined(detail.person),
            reason: typeof detail.reason === "string" ? detail.reason : undefined,
          },
        }
      }
      console.error("Could not register students", error)
      return { ok: false, error: { kind: "unavailable" } }
    }

    const row = data as RegisterRow
    switch (row.result) {
      case "duplicate":
        return {
          ok: false,
          error: {
            kind: "duplicate",
            duplicates: row.duplicates.map((d) => ({
              student: d.student,
              id: d.lead_id,
              admissionNumber: d.admission_number,
              status: d.status,
              closure: d.closure,
            })),
          },
        }
      case "questions":
        return { ok: true, data: { kind: "questions", questions: row.questions.map(questionOf) } }
      case "created":
        return {
          ok: true,
          data: {
            kind: "created",
            students: row.students.map((s) => ({
              student: s.student,
              leadId: s.lead_id,
              admissionNumber: s.admission_number,
              sibling: s.sibling
                ? { basis: s.sibling.basis, groupId: s.sibling.group_id, requestId: s.sibling.request_id }
                : null,
            })),
          },
        }
    }
  }
}

// Check-in of an Admission form family (#305): records the visit for the
// children of one Admission form submission and completes what the form did
// not ask or the family did not give, all or nothing. The class, year and
// Day or Boarding the family gave stay as they are, so a child carries only
// its lead and the answers staff confirm or complete. A brought-by or
// previous school left out keeps what the lead holds. People, questions and
// duplicates work as on the New Student form.
export type CheckInStudent = Pick<
  RegistrationStudent,
  | "firstName"
  | "fatherFirst"
  | "fatherMiddle"
  | "fatherLast"
  | "lastNameFrom"
  | "custodian"
  | "broughtBy"
  | "gender"
  | "previousSchool"
  | "siblingOf"
  | "notASibling"
  | "siblingFatherFullName"
  | "nameAnswer"
  | "requestNote"
  | "requestId"
> & { leadId: string }

export type CompleteAdmissionVisitInput = {
  visitDate: string
  people: RegistrationPerson[]
  students: CheckInStudent[]
}

export type CompleteAdmissionVisitOutcome =
  | { kind: "completed"; students: RegisteredStudent[] }
  | { kind: "questions"; questions: RegistrationQuestion[] }

export type CompleteAdmissionVisitError =
  | Exclude<RegisterStudentsError, { kind: "invalid" }>
  // `lead_id` reasons: `not_admission_form`, `other_submission`,
  // `not_found`, `repeated_on_form`. `sibling_of` adds `already_linked`;
  // `father_full_name` adds `linked_member`.
  | { kind: "invalid"; field: RegistrationInvalidField | "lead_id" | null; student?: number; person?: number; reason?: string }
  // The child's visit is recorded already.
  | { kind: "not-applied"; student?: number }

// The New Student form's payload without the class, year and Day or
// Boarding, which the family gave already.
function checkInPayload(student: CheckInStudent) {
  const payload: Record<string, unknown> = {
    lead_id: student.leadId,
    ...studentPayload({ ...student, className: "KG 1", enrollmentYear: 0, dayOrBoarding: "Day" }),
  }
  delete payload.class_name
  delete payload.enrollment_year
  delete payload.day_or_boarding
  return payload
}

export async function completeAdmissionVisit(
  supabase: SupabaseClient,
  input: CompleteAdmissionVisitInput,
): Promise<Result<CompleteAdmissionVisitOutcome, CompleteAdmissionVisitError> | NoAccess> {
  const args = {
    visited_on: input.visitDate,
    people: input.people.map(personPayload),
    students: input.students.map(checkInPayload),
  }

  let attempt = 0
  for (;;) {
    attempt += 1
    const { data, error } = await supabase.rpc("complete_admission_visit", args)
    const denied = noAccess(error)
    if (denied) return otherSchoolName(error) ?? denied
    if (error) {
      if (error.code === "40001" && attempt < 3) continue
      const detail = detailOf(error.details)
      const student = numberOrUndefined(detail.student)
      if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: { kind: "forbidden" } }
      if (error.message === "lead_closed") return { ok: false, error: { kind: "lead-closed", student } }
      if (error.message === "not_applied") return { ok: false, error: { kind: "not-applied", student } }
      if (error.message === "invalid" || error.message === "not_found" || error.code === "22P02") {
        return {
          ok: false,
          error: {
            kind: "invalid",
            field:
              typeof detail.field === "string"
                ? (detail.field as RegistrationInvalidField | "lead_id")
                : error.message === "not_found"
                  ? "sibling_of"
                  : null,
            student,
            person: numberOrUndefined(detail.person),
            reason: typeof detail.reason === "string" ? detail.reason : undefined,
          },
        }
      }
      console.error("Could not complete the visit", error)
      return { ok: false, error: { kind: "unavailable" } }
    }

    const row = data as
      | Exclude<RegisterRow, { result: "created" }>
      | { result: "completed"; students: Extract<RegisterRow, { result: "created" }>["students"] }
    switch (row.result) {
      case "duplicate":
        return {
          ok: false,
          error: {
            kind: "duplicate",
            duplicates: row.duplicates.map((d) => ({
              student: d.student,
              id: d.lead_id,
              admissionNumber: d.admission_number,
              status: d.status,
              closure: d.closure,
            })),
          },
        }
      case "questions":
        return { ok: true, data: { kind: "questions", questions: row.questions.map(questionOf) } }
      case "completed":
        return {
          ok: true,
          data: {
            kind: "completed",
            students: row.students.map((s) => ({
              student: s.student,
              leadId: s.lead_id,
              admissionNumber: s.admission_number,
              sibling: s.sibling
                ? { basis: s.sibling.basis, groupId: s.sibling.group_id, requestId: s.sibling.request_id }
                : null,
            })),
          },
        }
    }
  }
}

// A lead's parent or guardian, with this child's relationship to them.
export type LeadContact = {
  id: string
  fullName: string
  // This child's relationship to the contact, held on the lead (#312). Null
  // only on a current student, whose file gives the parent no relationship
  // (#581).
  relationship: Relationship | null
  relationshipDescription: string | null
  phone: string
  whatsapp: string | null
}

export type Lead = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  enrollmentYear: number
  dayOrBoarding: DayOrBoarding
  // Boy or girl (#449); null until the answer is given.
  gender: StudentGender | null
  status: LeadStatus
  closure: LeadClosure | null
  visitDate: string | null
  returningFamily: boolean
  // Kept for good once a reopening brings the lead back from Declined.
  initiallyDeclined: boolean
  // A student already at the school, imported to hold a seat (#581): never
  // an applicant, so no Visit date and no interview.
  currentStudent: boolean
  // Null only on a current student whose file named no parent (#581).
  contact: LeadContact | null
}

type LeadRow = {
  id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  enrollment_year: number
  day_or_boarding: DayOrBoarding
  gender: StudentGender | null
  status: LeadStatus
  closure: LeadClosure | null
  visit_date: string | null
  returning_family_joined: boolean
  returning_family_reapplied: boolean
  initially_declined: boolean
  current_student: boolean
  // The custodian's relationship to this child (#312); a current student may
  // have none, and no custodian either (#581).
  custodian_relationship: Relationship | null
  custodian_relationship_description: string | null
  guardian_contacts: {
    id: string
    full_name: string
    phone: string
    whatsapp: string | null
  } | null
}

// Whether the lead has been closed by a decline or a closure mark, which
// makes it read-only until a reopening.
export function isClosed(lead: { status: LeadStatus; closure: LeadClosure | null }) {
  return lead.status === "Declined" || lead.closure !== null
}

// An Admission Number as staff type it: ADMSN- in any case, or the five digits
// alone, with spaces around. Anything else is not an Admission Number.
export function parseAdmissionNumber(typed: string): string | null {
  const match = /^(?:ADMSN-)?(\d{5})$/i.exec(typed.trim())
  return match ? `ADMSN-${match[1]}` : null
}

// The id of the lead with this Admission Number, whatever its status or
// closure mark. Row-level security hides every lead from anyone without
// leads.view, so for them nothing is found.
export async function findLeadByAdmissionNumber(
  supabase: SupabaseClient,
  typed: string,
): Promise<Result<string, "not-found" | "unavailable">> {
  const admissionNumber = parseAdmissionNumber(typed)
  if (!admissionNumber) return { ok: false, error: "not-found" }

  const { data, error } = await supabase
    .from("leads")
    .select("id")
    .eq("admission_number", admissionNumber)
    .maybeSingle<{ id: string }>()

  if (error) {
    console.error("Could not look up an Admission Number", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: false, error: "not-found" }
  return { ok: true, data: data.id }
}

// One lead with its contact, for a signed-in staff member who may view
// leads. Row-level security returns nothing to anyone else, which reads as
// not found.
export async function getLead(supabase: SupabaseClient, id: string): Promise<Result<Lead, "not-found" | "unavailable">> {
  const { data, error } = await supabase
    .from("leads")
    .select(
      "id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, gender, status, closure, visit_date, returning_family_joined, returning_family_reapplied, initially_declined, current_student, custodian_relationship, custodian_relationship_description, guardian_contacts!guardian_contact_id (id, full_name, phone, whatsapp)",
    )
    .eq("id", id)
    .maybeSingle<LeadRow>()

  // A malformed id is a missing lead, not an outage.
  if (error && error.code === "22P02") return { ok: false, error: "not-found" }
  if (error) {
    console.error("Could not read a lead", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: false, error: "not-found" }

  return {
    ok: true,
    data: {
      id: data.id,
      admissionNumber: data.admission_number,
      studentName: data.student_name,
      className: data.class_name,
      enrollmentYear: data.enrollment_year,
      dayOrBoarding: data.day_or_boarding,
      gender: data.gender,
      status: data.status,
      closure: data.closure,
      visitDate: data.visit_date,
      returningFamily: data.returning_family_joined || data.returning_family_reapplied,
      initiallyDeclined: data.initially_declined,
      currentStudent: data.current_student,
      contact: data.guardian_contacts && {
        id: data.guardian_contacts.id,
        fullName: data.guardian_contacts.full_name,
        relationship: data.custodian_relationship,
        relationshipDescription: data.custodian_relationship_description,
        phone: data.guardian_contacts.phone,
        whatsapp: data.guardian_contacts.whatsapp,
      },
    },
  }
}

export const LEAD_STATUSES = ["Applied", "Visited", "Interviewed", "Enrolled", "Declined"] as const satisfies readonly LeadStatus[]

// Which leads the list shows by closure mark: those without one (the default),
// one mark, or every lead.
export const CLOSURE_FILTERS = ["open", "Inactive", "Archived", "all"] as const
export type ClosureFilter = (typeof CLOSURE_FILTERS)[number]

export const LEADS_PER_PAGE = 50

export type LeadSearch = {
  query?: string
  status?: LeadStatus
  closure?: ClosureFilter
  // Only leads whose latest group invitation for this Enrollment year carried
  // a link the year no longer has (#186).
  earlierLinkYear?: number
  // Only the leads one student import created ("Show them in the list").
  importBatchId?: string
  // Only the leads behind one Sibling follow-up count on Reports (#311).
  // The other filters don't apply with it: the count already chose.
  siblingFollowUp?: SiblingFollowUp
  // From 1.
  page: number
}

// The Sibling follow-up counts a list can show the leads of
// (leads_for_sibling_follow_up).
export const SIBLING_FOLLOW_UPS = ["not_known", "missing", "kept_ten", "no_full", "fee_edit_needed"] as const
export type SiblingFollowUp = (typeof SIBLING_FOLLOW_UPS)[number]

export type LeadListItem = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  enrollmentYear: number
  dayOrBoarding: DayOrBoarding
  status: LeadStatus
  closure: LeadClosure | null
  returningFamily: boolean
  initiallyDeclined: boolean
  // Created by the workbook import of applicants (never a current student's import).
  imported: boolean
  // A student already at the school (#581). The list leaves them out; a
  // name or Admission Number search finds them.
  currentStudent: boolean
  createdAt: string
  // The parent or guardian's full name; null if it can't be read.
  custodianName: string | null
}

export type LeadSearchResults = {
  // What the query was read as: an Admission Number, part of a name, or
  // nothing, which lists leads under the filters.
  mode: "number" | "name" | "list"
  leads: LeadListItem[]
  total: number
  page: number
  pageCount: number
}

type LeadListRow = {
  id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  enrollment_year: number
  day_or_boarding: DayOrBoarding
  status: LeadStatus
  closure: LeadClosure | null
  returning_family_joined: boolean
  returning_family_reapplied: boolean
  initially_declined: boolean
  import_batch_id: string | null
  current_student: boolean
  created_at: string
  guardian_contacts: { full_name: string } | null
}

const LEAD_LIST_COLUMNS =
  "id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, closure, returning_family_joined, returning_family_reapplied, initially_declined, import_batch_id, current_student, created_at, guardian_contacts!guardian_contact_id (full_name)"

// A page number past any real list. Larger ones would overflow the offset.
export const LAST_PAGE = 10_000

// Part of a name as the database keys names (lowercase, single spaces), as a
// regular expression that matches it anywhere in the key, every character
// taken literally. Not LIKE: PostgREST turns * into a wildcard there, with
// no way to escape it.
function namePattern(query: string) {
  const key = query.replace(/\s+/g, " ").toLowerCase()
  return key.replace(/[.*+?^${}()|[\]\\]/g, (character) => `\\${character}`)
}

// Finds leads for the Leads screen. A query that reads as an Admission Number
// finds that lead exactly, whatever its status or closure mark. Any other
// query matches part of the student's name, ignoring case and spacing, and
// lists leads without a closure mark first (Declined among them by name),
// then Inactive and Archived ones. With no query, the list shows leads under
// the filters, newest first; the filters apply only to this list. Row-level
// security shows nothing to anyone without leads.view.
export async function searchLeads(
  supabase: SupabaseClient,
  search: LeadSearch,
): Promise<Result<LeadSearchResults, "unavailable">> {
  const page = Number.isInteger(search.page) && search.page > 0 ? Math.min(search.page, LAST_PAGE) : 1
  const query = (search.query ?? "").trim()
  const admissionNumber = parseAdmissionNumber(query)
  const mode = !query ? "list" : admissionNumber ? "number" : "name"

  const build = (head = false) => {
    const fromLeads = () => supabase.from("leads").select(LEAD_LIST_COLUMNS, { count: "exact", head })
    // The earlier-link filter reads leads rows from a function, filtered and
    // paged the same way as the table.
    if (mode === "list" && search.siblingFollowUp) {
      return (
        supabase
          .rpc("leads_for_sibling_follow_up", { kind: search.siblingFollowUp }, { count: "exact", head })
          .select(LEAD_LIST_COLUMNS) as unknown as ReturnType<typeof fromLeads>
      )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
    }
    const select =
      mode === "list" && search.earlierLinkYear !== undefined
        ? (supabase
            .rpc("leads_with_earlier_group_link", { link_year: search.earlierLinkYear }, { count: "exact", head })
            .select(LEAD_LIST_COLUMNS) as unknown as ReturnType<typeof fromLeads>)
        : fromLeads()
    if (mode === "number") return select.eq("admission_number", admissionNumber)
    if (mode === "name") {
      return select
        .filter("student_name_key", "imatch", namePattern(query))
        .order("closure", { ascending: true, nullsFirst: true })
        .order("student_name_key")
        .order("id")
    }
    // The list is applicants: current students are found by name or number only (#581).
    let list = select.eq("current_student", false)
    const closure = search.closure ?? "open"
    if (closure === "open") list = list.is("closure", null)
    else if (closure !== "all") list = list.eq("closure", closure)
    if (search.status) list = list.eq("status", search.status)
    if (search.importBatchId) list = list.eq("import_batch_id", search.importBatchId)
    return list.order("created_at", { ascending: false }).order("id", { ascending: false })
  }

  const from = (page - 1) * LEADS_PER_PAGE
  const found = await build().range(from, from + LEADS_PER_PAGE - 1).overrideTypes<LeadListRow[], { merge: false }>()
  let { data, count, error } = found

  // PostgREST refuses a range past the last row. That page is empty, and a
  // count alone still says how many pages there are.
  if (error?.code === "PGRST103") {
    const counted = await build(true)
    ;({ count, error } = counted)
    data = []
  }
  if (error) {
    console.error("Could not search leads", error)
    return { ok: false, error: "unavailable" }
  }

  const total = count ?? 0
  return {
    ok: true,
    data: {
      mode,
      total,
      page,
      pageCount: Math.max(1, Math.ceil(total / LEADS_PER_PAGE)),
      leads: (data ?? []).map((row) => ({
        id: row.id,
        admissionNumber: row.admission_number,
        studentName: row.student_name,
        className: row.class_name,
        enrollmentYear: row.enrollment_year,
        dayOrBoarding: row.day_or_boarding,
        status: row.status,
        closure: row.closure,
        returningFamily: row.returning_family_joined || row.returning_family_reapplied,
        initiallyDeclined: row.initially_declined,
        imported: row.import_batch_id !== null && !row.current_student,
        currentStudent: row.current_student,
        createdAt: row.created_at,
        custodianName: row.guardian_contacts?.full_name ?? null,
      })),
    },
  }
}

// How many leads the export's "Which applicants" choices would take: every
// applicant, closed ones included, and each Enrollment year's. Current
// students are not applicants and export_leads leaves them out (#581).
// Row-level security counts nothing for anyone without leads.view.
export async function countLeadsByYear(
  supabase: SupabaseClient,
  years: readonly number[],
): Promise<Result<{ all: number; byYear: Record<number, number> }, "unavailable">> {
  const count = (year?: number) => {
    const query = supabase.from("leads").select("id", { count: "exact", head: true }).eq("current_student", false)
    return year === undefined ? query : query.eq("enrollment_year", year)
  }
  const [all, ...perYear] = await Promise.all([count(), ...years.map((year) => count(year))])
  const failed = [all, ...perYear].find((answer) => answer.error)
  if (failed) {
    console.error("Could not count leads", failed.error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: { all: all.count ?? 0, byYear: Object.fromEntries(years.map((year, i) => [year, perYear[i].count ?? 0])) },
  }
}

// ---------------------------------------------------------------------------
// Corrections. Each is a database function that checks the permission
// itself and never touches the Admission Number or the status.
// ---------------------------------------------------------------------------

// The student's details a correction may change. A field left out keeps its
// value. `nameParts` builds both the student's and the father's names through
// registration_name and stores `lastNameFrom` (#511); a one-box `fullName`
// change clears `lastNameFrom`.
export type LeadDetailsChanges = Partial<NewStudent> & {
  nameParts?: StudentNameParts & { lastNameFrom?: LastNameFrom }
}

// The parent/guardian details a correction may change. A field left out keeps
// its value; an empty WhatsApp number means the same as the phone.
export type ContactChanges = Partial<Omit<NewContact, "relationshipDescription" | "whatsapp">> & {
  relationshipDescription?: string | null
  whatsapp?: string | null
}

export type CorrectionError =
  | { kind: "duplicate"; lead: ExistingLead }
  | { kind: "forbidden" }
  | { kind: "not-found" }
  // Declined, Inactive and Archived leads are read-only, and so is a contact
  // whose children are all closed.
  | { kind: "closed" }
  // An Applied lead has no visit whose date could be corrected.
  | { kind: "not-visited" }
  // The children on a contact are no longer the ones the staff member saw.
  | { kind: "children-changed" }
  // A separate WhatsApp number needs its dependent Phone change first.
  | { kind: "phone-first" }
  | { kind: "invalid"; field: InvalidField | null }
  | { kind: "unavailable" }

type CorrectionRow =
  | { result: "updated" }
  | { result: "duplicate"; lead_id: string; admission_number: string; status: LeadStatus; closure: LeadClosure | null }

type RpcAnswer = { data: unknown; error: { message: string; details?: string | null; code?: string } | null }

async function correction(call: PromiseLike<RpcAnswer>, what: string): Promise<Result<null, CorrectionError> | NoAccess> {
  const { data, error } = await call
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted") return { ok: false, error: { kind: "forbidden" } }
    // A malformed id is a missing lead, not an outage.
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: { kind: "not-found" } }
    // `lead_closed` comes from assert_lead_open; `closed` from the checks on
    // every child on a contact.
    if (error.message === "closed" || error.message === "lead_closed") return { ok: false, error: { kind: "closed" } }
    if (error.message === "not_visited") return { ok: false, error: { kind: "not-visited" } }
    if (error.message === "children_changed") return { ok: false, error: { kind: "children-changed" } }
    if (error.message === "phone_first") return { ok: false, error: { kind: "phone-first" } }
    if (error.message === "invalid") {
      return { ok: false, error: { kind: "invalid", field: invalidFieldOf(error.details) } }
    }
    console.error(`Could not ${what}`, error)
    return { ok: false, error: { kind: "unavailable" } }
  }

  const row = data as CorrectionRow | null
  if (row?.result === "duplicate") {
    return {
      ok: false,
      error: {
        kind: "duplicate",
        lead: { id: row.lead_id, admissionNumber: row.admission_number, status: row.status, closure: row.closure },
      },
    }
  }
  return { ok: true, data: null }
}

// The entries whose value was given, so a field left out stays out.
function given(values: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
}

// Corrects the student's name, class, enrollment year, Day or boarding, or
// Boy or girl (which can be given or changed, never cleared).
// Needs leads.edit. A new name that would match another lead under the
// duplicate rule is refused as `duplicate`, with that lead. A class change
// out of the assignee's schools removes the assignee (school split, ADR
// 0011): `assigneeCleared` is their name, else null.
export async function updateLeadDetails(
  supabase: SupabaseClient,
  id: string,
  changes: LeadDetailsChanges,
): Promise<Result<{ assigneeCleared: string | null }, CorrectionError> | NoAccess> {
  const parts = changes.nameParts
  let assigneeCleared: string | null = null
  const saved = await correction(
    supabase.rpc("update_lead_details", {
      lead_id: id,
      changes: given({
        full_name: changes.fullName,
        ...(parts
          ? {
              first_name: parts.firstName,
              father_first: parts.fatherFirst,
              father_middle: parts.fatherMiddle,
              father_last: parts.fatherLast,
              ...(parts.lastNameFrom !== undefined ? { last_name_from: parts.lastNameFrom } : {}),
            }
          : {}),
        class_name: changes.className,
        enrollment_year: changes.enrollmentYear,
        day_or_boarding: changes.dayOrBoarding,
        gender: changes.gender,
      }),
    }).then((answer) => {
      assigneeCleared = (answer.data as { assignee_cleared?: string | null } | null)?.assignee_cleared ?? null
      return answer
    }),
    "correct a lead's details",
  )
  return saved.ok ? { ok: true, data: { assigneeCleared } } : saved
}

// Corrects a parent/guardian contact, for every child on it. Needs
// leads.edit. Numbers are normalized as at creation, and a new number that
// would make any of those children match another lead is refused as
// `duplicate`, with that lead. A contact is refused as `closed` only when every
// child on it is closed: while an open child holds it, it stays editable for
// them all. With `expectedChildren`, the ids of the leads the staff member was
// told the change reaches, a contact whose children differ by then is refused
// as `children-changed`.
// With `sourceLeadId`, that lead must still be open and on this contact;
// the database holds it through the write. Re-application Apply uses this.
// The relationship is each child's own (#312): a change goes to the child
// edited (`childId`, or the source lead) and to every child on the contact
// that held the same relationship before. With neither, a relationship is
// accepted only when no child would change.
export async function updateGuardianContact(
  supabase: SupabaseClient,
  contactId: string,
  changes: ContactChanges,
  expectedChildren?: string[],
  sourceLeadId?: string,
  childId?: string,
): Promise<Result<null, CorrectionError> | NoAccess> {
  const leadId = sourceLeadId ?? childId
  return correction(
    supabase.rpc(sourceLeadId === undefined ? "update_guardian_contact" : "update_guardian_contact_for_lead", {
      ...(leadId === undefined ? {} : { lead_id: leadId }),
      contact_id: contactId,
      changes: given({
        full_name: changes.fullName,
        relationship: changes.relationship,
        relationship_description: changes.relationshipDescription,
        phone: changes.phone,
        whatsapp: changes.whatsapp,
      }),
      expected_lead_ids: expectedChildren ?? null,
    }),
    "correct a contact",
  )
}

// Corrects the Visit date of a lead that has one. Needs visits.record, and
// refuses a date later than today in Tanzania.
export async function correctVisitDate(
  supabase: SupabaseClient,
  id: string,
  visitDate: string,
): Promise<Result<null, CorrectionError> | NoAccess> {
  return correction(supabase.rpc("correct_visit_date", { lead_id: id, visited_on: visitDate }), "correct a Visit date")
}

export type ContactChild = {
  id: string
  admissionNumber: string
  studentName: string
  status: LeadStatus
  closure: LeadClosure | null
}

type ContactChildRow = {
  id: string
  admission_number: string
  student_name: string
  status: LeadStatus
  closure: LeadClosure | null
}

// Every lead on a contact, oldest first: the children a change to it reaches.
export async function listContactChildren(
  supabase: SupabaseClient,
  contactId: string,
): Promise<Result<ContactChild[], "unavailable">> {
  const { data, error } = await supabase
    .from("leads")
    .select("id, admission_number, student_name, status, closure")
    .eq("guardian_contact_id", contactId)
    .order("created_at")
    .order("id")
    .overrideTypes<ContactChildRow[], { merge: false }>()

  if (error) {
    console.error("Could not list a contact's children", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: data.map((row) => ({
      id: row.id,
      admissionNumber: row.admission_number,
      studentName: row.student_name,
      status: row.status,
      closure: row.closure,
    })),
  }
}

// ---------------------------------------------------------------------------
// Recording the visit of an Applied family: a database function that checks
// the permission itself and moves a lead from Applied to Visited, and nothing
// else.
// ---------------------------------------------------------------------------

export type RecordVisitError =
  | { kind: "forbidden" }
  | { kind: "not-found" }
  // Only an Applied lead has a first visit still to record, so no lead goes
  // backwards and none records a second one.
  | { kind: "not-applied" }
  // An Applied lead marked Inactive or Archived is read-only.
  | { kind: "closed" }
  | { kind: "invalid"; field: InvalidField | null }
  | { kind: "unavailable" }

// Records that an Applied family came to campus on `visitDate`, which moves
// the lead to Visited. Needs visits.record, and refuses a date later than
// today in Tanzania.
export async function recordVisit(
  supabase: SupabaseClient,
  id: string,
  visitDate: string,
): Promise<Result<null, RecordVisitError> | NoAccess> {
  const { error } = await supabase.rpc("record_visit", { lead_id: id, visited_on: visitDate })
  const denied = noAccess(error)
  if (denied) return denied
  if (!error) return { ok: true, data: null }

  // 42501: the function isn't granted to the caller at all, as for someone
  // signed out.
  if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: { kind: "forbidden" } }
  // A malformed id is a missing lead, not an outage.
  if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: { kind: "not-found" } }
  if (error.message === "not_applied") return { ok: false, error: { kind: "not-applied" } }
  if (error.message === "lead_closed") return { ok: false, error: { kind: "closed" } }
  if (error.message === "invalid") return { ok: false, error: { kind: "invalid", field: invalidFieldOf(error.details) } }
  // 22007 and 22008: a date that isn't on the calendar, such as 31 February,
  // refused before the function runs.
  if (error.code === "22007" || error.code === "22008") return { ok: false, error: { kind: "invalid", field: "visit_date" } }
  console.error("Could not record a visit", error)
  return { ok: false, error: { kind: "unavailable" } }
}

// ---------------------------------------------------------------------------
// Matching a walk-in parent to a known Family. Phones only, never names.
// ---------------------------------------------------------------------------

export type FamilyChild = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  enrollmentYear: number
  status: LeadStatus
  closure: LeadClosure | null
  // On a contact the Admission form matched to this Family, which staff have
  // not yet confirmed.
  unconfirmed: boolean
}

export type FamilyContact = {
  id: string
  fullName: string
  phone: string
  whatsapp: string | null
  // Every lead on this contact, oldest first, then, marked unconfirmed, the
  // leads the Admission form matched to it that staff have not yet confirmed.
  children: FamilyChild[]
}

export type FamilyMatch = {
  // The numbers as given, normalized the way contacts store them. A WhatsApp
  // number equal to the phone reads as none.
  phone: string
  whatsapp: string | null
  // Oldest first. Empty when nobody holds either number.
  contacts: FamilyContact[]
}

export type FindFamilyError =
  | { kind: "forbidden" }
  | { kind: "invalid"; field: "phone" | "whatsapp" | null }
  | { kind: "unavailable" }

type FamilyMatchRow = {
  phone: string
  whatsapp: string | null
  contacts: {
    id: string
    full_name: string
    phone: string
    whatsapp: string | null
    children: FamilyChildRow[]
  }[]
}

type FamilyChildRow = {
  id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  enrollment_year: number
  status: LeadStatus
  closure: LeadClosure | null
  contact_id: string
  unconfirmed: boolean
}

function familyChild(row: FamilyChildRow): FamilyChild {
  return {
    id: row.id,
    admissionNumber: row.admission_number,
    studentName: row.student_name,
    className: row.class_name,
    enrollmentYear: row.enrollment_year,
    status: row.status,
    closure: row.closure,
    unconfirmed: row.unconfirmed,
  }
}

// Every contact whose direct or WhatsApp number equals either given number,
// once both are normalized, each with its Family's children. Needs
// leads.view. A number that is not a phone number is refused as `invalid`,
// naming the field.
export async function findFamilyByPhone(
  supabase: SupabaseClient,
  numbers: { phone: string; whatsapp?: string | null },
): Promise<Result<FamilyMatch, FindFamilyError>> {
  const { data, error } = await supabase.rpc("find_family_by_phone", {
    phone: numbers.phone,
    whatsapp: numbers.whatsapp ?? null,
  })

  if (error) {
    if (error.message === "not_permitted") return { ok: false, error: { kind: "forbidden" } }
    if (error.message === "invalid") {
      const field = invalidFieldOf(error.details)
      return { ok: false, error: { kind: "invalid", field: field === "phone" || field === "whatsapp" ? field : null } }
    }
    console.error("Could not look for a Family by phone", error)
    return { ok: false, error: { kind: "unavailable" } }
  }

  const row = data as FamilyMatchRow
  return {
    ok: true,
    data: {
      phone: row.phone,
      whatsapp: row.whatsapp,
      contacts: row.contacts.map((contact) => ({
        id: contact.id,
        fullName: contact.full_name,
        phone: contact.phone,
        whatsapp: contact.whatsapp,
        children: contact.children.map(familyChild),
      })),
    },
  }
}

// The father's full name each of these leads holds, by lead id, for the
// Register students form's on-file sibling question (#308). Row-level
// security answers only staff who may view leads; a lead with no father's
// name is left out.
export async function getFathersOfLeads(
  supabase: SupabaseClient,
  leadIds: string[],
): Promise<Result<Record<string, string>, "unavailable">> {
  if (leadIds.length === 0) return { ok: true, data: {} }
  const { data, error } = await supabase.from("leads").select("id, father_full_name").in("id", leadIds)
  if (error) {
    console.error("Could not read the fathers' names of leads", error)
    return { ok: false, error: "unavailable" }
  }
  const fathers: Record<string, string> = {}
  for (const row of data as { id: string; father_full_name: string | null }[]) {
    if (row.father_full_name) fathers[row.id] = row.father_full_name
  }
  return { ok: true, data: fathers }
}

/**
 * When a lead's record was made. Among siblings with the same fee the
 * database makes the older record the full payer, then the lower lead id
 * (choose_full_payer), so the fee step reads it to name the same one.
 */
export async function getLeadCreatedAt(supabase: SupabaseClient, leadId: string): Promise<Result<string, "unavailable">> {
  const { data, error } = await supabase.from("leads").select("created_at").eq("id", leadId).maybeSingle<{ created_at: string }>()
  if (error || !data) {
    if (error) console.error("Could not read when a lead was made", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: data.created_at }
}

// ---------------------------------------------------------------------------
// The Family link on the lead screen: which Family a lead belongs to, and
// settling an unconfirmed match the Admission form left. Each write is a
// database function that checks leads.edit itself.
// ---------------------------------------------------------------------------

export type LeadFamilyChild = FamilyChild & {
  // Whether the child is on the same contact as the lead: a brother or sister
  // a change to that contact reaches, and who moves with the lead when its
  // match is confirmed.
  onLeadContact: boolean
}

export type LeadFamily = {
  // The contact the Admission form matched this lead's parent to, which staff
  // have not yet confirmed, or null when there is nothing to settle.
  // Its relationship is the matched parent's to their first child, empty
  // when no child is on that contact (#312).
  pendingMatch:
    | (Omit<FamilyContact, "children"> & { relationship: Relationship | null; relationshipDescription: string | null })
    | null
  // The Family's children, the lead included: those on the Family's contact,
  // oldest first, then those still unconfirmed. With a pending match, the
  // Family is the matched one, and the lead is among the unconfirmed.
  children: LeadFamilyChild[]
}

type LeadFamilyRow = {
  contact_id: string
  pending_match: {
    id: string
    full_name: string
    relationship: Relationship | null
    relationship_description: string | null
    phone: string
    whatsapp: string | null
  } | null
  children: FamilyChildRow[]
}

// The Family a lead belongs to, for anyone who may view leads.
export async function getLeadFamily(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<LeadFamily, "not-found" | "forbidden" | "unavailable">> {
  const { data, error } = await supabase.rpc("lead_family", { lead_id: leadId })
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    // A malformed id is a missing lead, not an outage.
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
    console.error("Could not read a lead's Family", error)
    return { ok: false, error: "unavailable" }
  }

  const row = data as LeadFamilyRow
  const matched = row.pending_match
  return {
    ok: true,
    data: {
      pendingMatch: matched && {
        id: matched.id,
        fullName: matched.full_name,
        relationship: matched.relationship,
        relationshipDescription: matched.relationship_description,
        phone: matched.phone,
        whatsapp: matched.whatsapp,
      },
      children: row.children.map((child) => ({
        ...familyChild(child),
        onLeadContact: child.contact_id === row.contact_id,
      })),
    },
  }
}

export type FamilyLinkError =
  | CorrectionError
  // The lead's contact has no unconfirmed match to confirm or reject.
  | { kind: "no-pending-match" }
  // The lead is alone on its contact, so there is no Family to leave.
  | { kind: "not-shared" }

async function familyLink(call: PromiseLike<RpcAnswer>, what: string): Promise<Result<null, FamilyLinkError> | NoAccess> {
  const answer = await call
  const code = answer.error?.message
  if (code === "no_pending_match") return { ok: false, error: { kind: "no-pending-match" } }
  if (code === "not_shared") return { ok: false, error: { kind: "not-shared" } }
  // 42501: the function isn't granted to the caller at all, as for someone
  // signed out.
  if (answer.error?.code === "42501") return { ok: false, error: { kind: "forbidden" } }
  return correction(Promise.resolve(answer), what)
}

// Confirms that the parent the Admission form matched is the same person.
// Every child on the lead's contact moves into the matched Family. Needs
// leads.edit. With `expectedChildren`, the ids of the leads the staff member
// was told move, a contact whose children differ by then is refused as
// `children-changed`. A child who would then match another lead under the
// duplicate rule is refused as `duplicate`, with that lead.
export async function confirmFamilyMatch(
  supabase: SupabaseClient,
  leadId: string,
  expectedChildren?: string[],
): Promise<Result<null, FamilyLinkError> | NoAccess> {
  return familyLink(
    supabase.rpc("confirm_family_match", { lead_id: leadId, expected_lead_ids: expectedChildren ?? null }),
    "confirm a Family match",
  )
}

// Rejects the match: the parent is someone else. The match is cleared for
// every child on the lead's contact, and so is their Family cause of the
// Returning family badge. Needs leads.edit; `expectedChildren` as for
// confirming.
export async function rejectFamilyMatch(
  supabase: SupabaseClient,
  leadId: string,
  expectedChildren?: string[],
): Promise<Result<null, FamilyLinkError> | NoAccess> {
  return familyLink(
    supabase.rpc("reject_family_match", { lead_id: leadId, expected_lead_ids: expectedChildren ?? null }),
    "reject a Family match",
  )
}

// Separates a lead from the Family it shares a contact with: it gets its own
// copy of the contact and loses the Family cause of the Returning family
// badge. Needs leads.edit.
export async function separateFromFamily(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<null, FamilyLinkError> | NoAccess> {
  return familyLink(supabase.rpc("separate_from_family", { lead_id: leadId }), "separate a lead from its Family")
}
