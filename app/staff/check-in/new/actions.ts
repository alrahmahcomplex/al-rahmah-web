"use server"

import { fatherNameMatch } from "@/lib/father-name"
import { getLeadFee } from "@/lib/services/lead-fees"
import {
  findFamilyByPhone,
  getFathersOfLeads,
  getLeadCreatedAt,
  MAX_STUDENTS_PER_FORM,
  registerStudents,
  type RegistrationInvalidField,
  type RegistrationPerson,
  type RegistrationQuestion,
  type RegistrationStudent,
} from "@/lib/services/leads"
import { asNotFound } from "@/lib/services/no-access"
import { setLeadReferralCode } from "@/lib/services/referral"
import { explainSiblingGroup } from "@/lib/services/sibling-counts"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { KnownContact, OnFileFee } from "./model"
import { mayRegister } from "./permissions"
import { isPerson, isStudent, str, UUID } from "./shapes"

// Register students (#308): the form's three calls. Server Actions take input
// from anyone who can post to them, so each shape is checked here; the
// database then checks every rule and permission again.

export type RegisterFamilyForm = {
  visitDate: string
  people: RegistrationPerson[]
  students: RegistrationStudent[]
  // The family's Discount code, put on every student once they are saved. Null for none.
  code: string | null
}

export type RegisterFamilyOutcome =
  | {
      status: "created"
      students: { student: number; leadId: string; admissionNumber: string }[]
      // How many new students hold the Sibling 10%, and how many wait on a Sibling request.
      ten: number
      requests: number
      // Students the Discount code could not be put on.
      codeMissed: number
    }
  | { status: "questions"; questions: RegistrationQuestion[] }
  | { status: "duplicate"; duplicates: { student: number; admissionNumber: string; leadId: string }[] }
  | { status: "refused"; field: RegistrationInvalidField | null; student?: number; person?: number; reason?: string }
  | { status: "closed"; student?: number }
  // A sibling answer about `student` would change the father's name of a brother or sister in the other school.
  | { status: "other-school-name"; student: number }
  | { status: "forbidden" }
  | { status: "unavailable" }

/** Saves the whole form, every student or none. Questions come back before anything is saved. */
export async function registerFamily(form: RegisterFamilyForm): Promise<RegisterFamilyOutcome> {
  const { visitDate, people, students, code } = form ?? {}
  if (
    !str(visitDate) || !/^\d{4}-\d{2}-\d{2}$/.test(visitDate) ||
    !Array.isArray(people) || !Array.isArray(students) ||
    students.length < 1 || students.length > MAX_STUDENTS_PER_FORM || people.length < 1 || people.length > students.length ||
    !people.every(isPerson) || !students.every((s) => isStudent(s, people.length, students.length)) ||
    !(code === null || str(code, 60))
  ) {
    return { status: "refused", field: null }
  }

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.create")
  if (!allowed.ok) return { status: allowed.error === "forbidden" ? "forbidden" : "unavailable" }
  // The page's rule holds here too: registering needs the fees as well (owner, 2026-11-17).
  if (!mayRegister(allowed.data.permissions)) return { status: "forbidden" }

  const result = await registerStudents(supabase, { visitDate, people, students })
  if (!result.ok) {
    // A sibling the form was not offered, in a school the caller may not see,
    // reads as one not found.
    const e = asNotFound(result.error, { kind: "invalid", field: "sibling_of" })
    switch (e.kind) {
      case "other-school-name":
        return { status: "other-school-name", student: e.student }
      case "duplicate":
        return { status: "duplicate", duplicates: e.duplicates.map((d) => ({ student: d.student, admissionNumber: d.admissionNumber, leadId: d.id })) }
      case "invalid":
        return { status: "refused", field: e.field, student: e.student, person: e.person, reason: e.reason }
      case "lead-closed":
        return { status: "closed", student: e.student }
      case "forbidden":
        return { status: "forbidden" }
      default:
        return { status: "unavailable" }
    }
  }
  if (result.data.kind === "questions") return { status: "questions", questions: result.data.questions }

  const saved = result.data.students
  let codeMissed = 0
  if (code && code.trim()) {
    for (const s of saved) {
      try {
        const put = await setLeadReferralCode(supabase, s.leadId, code)
        if (!put.ok) {
          codeMissed++
          console.error("A new student's Discount code was not saved", put.error)
        }
      } catch (error) {
        codeMissed++
        console.error("A new student's Discount code was not saved", error)
      }
    }
  }

  // The 10% the database gave, read once per group. A group that can't be
  // read counts nothing rather than guessing.
  const newIds = new Set(saved.map((s) => s.leadId))
  const seen = new Set<string>()
  let ten = 0
  for (const s of saved) {
    if (!s.sibling || seen.has(s.sibling.groupId)) continue
    seen.add(s.sibling.groupId)
    const explained = await explainSiblingGroup(supabase, s.leadId)
    if (explained.ok) ten += explained.data.members.filter((m) => newIds.has(m.leadId) && m.result === "ten").length
  }
  const requests = saved.filter((s) => s.sibling?.basis === "request_needed").length

  return {
    status: "created",
    students: saved.map((s) => ({ student: s.student, leadId: s.leadId, admissionNumber: s.admissionNumber })),
    ten,
    requests,
    codeMissed,
  }
}

export type CustodianFamilyOutcome =
  | { status: "found"; contacts: KnownContact[] }
  | { status: "none" }
  // A role without leads.view, or a number that can't be read: go on without the check.
  | { status: "skipped" }
  | { status: "unavailable" }

/** The people on file who hold this number, with their children and each child's father's name. */
export async function findCustodianFamily(phone: string, whatsapp: string | null): Promise<CustodianFamilyOutcome> {
  if (!str(phone, 40) || !(whatsapp === null || str(whatsapp, 40))) return { status: "skipped" }
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.view")
  if (!allowed.ok) return { status: allowed.error === "forbidden" ? "skipped" : "unavailable" }

  const found = await findFamilyByPhone(supabase, { phone, whatsapp })
  if (!found.ok) return { status: found.error.kind === "unavailable" ? "unavailable" : "skipped" }
  // Only children on the contact itself: the save looks for siblings there.
  const contacts = found.data.contacts.map((c) => ({ ...c, children: c.children.filter((child) => !child.unconfirmed) }))
  if (contacts.length === 0) return { status: "none" }

  const fathers = await getFathersOfLeads(supabase, contacts.flatMap((c) => c.children.map((child) => child.id)))
  if (!fathers.ok) return { status: "unavailable" }
  return {
    status: "found",
    contacts: contacts.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      whatsapp: c.whatsapp,
      children: c.children.map((child) => ({
        id: child.id,
        admissionNumber: child.admissionNumber,
        studentName: child.studentName,
        className: child.className,
        status: child.status,
        closure: child.closure,
        fatherFullName: fathers.data[child.id] ?? null,
      })),
    })),
  }
}

// Unavailable: the group or the fee could not be read, so the fee step has nothing to show for this child.
export type OnFileSiblingOutcome = { status: "read"; fee: OnFileFee } | { status: "unavailable" }

/** sibling_basis_counts in the database: a member waiting on a Sibling request, or refused, does not count. */
const basisCounts = (basis: string | null) => basis === "matched" || basis === "typo_confirmed" || basis === "granted"

/**
 * A child on file staff may link a student to, as the save will find it: its
 * fee, who in its group gives the 10%, the fathers' names a new sibling is
 * compared with, and whether it may be the full payer.
 */
export async function readOnFileSibling(leadId: string): Promise<OnFileSiblingOutcome> {
  if (!str(leadId) || !UUID.test(leadId)) return { status: "unavailable" }
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.view")
  if (!allowed.ok) return { status: "unavailable" }

  const [explained, fee, created] = await Promise.all([explainSiblingGroup(supabase, leadId), getLeadFee(supabase, leadId), getLeadCreatedAt(supabase, leadId)])
  // A fee that can't be read is not "no Fee schedule": the preview would charge full where the save gives the 10%.
  // Without the record's age the preview can't tell who the database picks among equal fees.
  if (!explained.ok || !fee.ok || !created.ok) return { status: "unavailable" }
  const members = explained.data.members
  const self = members.find((m) => m.leadId === leadId)
  if (!self) return { status: "unavailable" }
  // Without the fathers' names the form can't tell which question the save will ask, so it doesn't guess.
  const fathers = await getFathersOfLeads(supabase, members.map((m) => m.leadId))
  if (!fathers.ok) return { status: "unavailable" }
  const name = (id: string | null) => members.find((m) => m.leadId === id)?.studentName ?? null
  const counting = (id: string | null) => {
    const m = members.find((x) => x.leadId === id)
    return !!m && m.leadOpen && m.status !== "Declined"
  }

  // What link_sibling_locked compares a new sibling's father's name with (sibling_name_check): the members
  // the group counts by, lowest lead id first, and the child itself when it counts.
  const inGroup = explained.data.groupId !== null
  const father = fathers.data[leadId] ?? null
  const counted = members
    .filter((m) => inGroup && m.leadId !== leadId && !m.legacy && basisCounts(m.basis) && !!fathers.data[m.leadId])
    .map((m) => ({ leadId: m.leadId, name: m.studentName, father: fathers.data[m.leadId] }))
    .sort((a, b) => (a.leadId < b.leadId ? -1 : 1))
  // In no group it joins as matched. A member under the old family rule is checked as it is linked: it counts
  // when the group has no name to check against, or one of them is its own.
  const selfCounts =
    !inGroup || (self.legacy ? counted.length === 0 || counted.some((m) => fatherNameMatch(father, m.father) === "same") : basisCounts(self.basis))
  // choose_full_payer's own conditions for a member it ranks. Those of the lead itself hold in any group it
  // counts in, so check-in reads them for a child whose group the save makes.
  const unranked =
    !self.leadOpen || self.status === "Enrolled" || self.status === "Declined" || self.source === "manual" || self.lockedResult !== null || self.largerDiscount !== null
  const mayPayFull = selfCounts && !unranked

  return {
    status: "read",
    fee: {
      leadId,
      createdAt: created.data,
      name: self.studentName,
      className: self.className,
      status: self.status,
      fee: fee.data.kind === "fee" ? fee.data.bandFee : null,
      pays: fee.data.kind === "fee" ? fee.data.schoolFee : null,
      anchorName: explained.data.anchors.length > 0 ? name(explained.data.anchors[0]) : self.status === "Enrolled" && self.result !== "ten" ? self.studentName : null,
      fullPayerName: counting(explained.data.fullPayerLeadId) ? name(explained.data.fullPayerLeadId) : null,
      groupId: explained.data.groupId,
      father,
      counted,
      selfCounts,
      mayPayFull,
      unranked,
      manual: self.source === "manual",
    },
  }
}
