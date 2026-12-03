import "server-only"

import type { LastNameFrom } from "@/lib/names"
import type { Permission } from "@/lib/permissions"
import { getInterviewRegistration, getLeadInterviews } from "@/lib/services/interviews"
import { getLeadFatherAndSchool, type LeadPreviousSchool } from "@/lib/services/lead-details"
import { getLeadFee } from "@/lib/services/lead-fees"
import { getLeadAccess, listHiddenChildren, type HiddenChild } from "@/lib/services/lead-access"
import { getLead, isClosed, listContactChildren, type Lead } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import { schoolOfClass } from "@/lib/school-of-class"
import { createClient } from "@/utils/supabase/server"

import { readSiblingGroup, type SiblingPerson } from "../applicants/[id]/sibling-read"
import { byCustodian } from "./model"

// Everything the Family page shows, read lead by lead with the staff
// member's own session, so row-level security decides what they see. A
// student in a school they can't see shows by name and class only, when the
// database names them as a child of a family they see a child of (school
// split, #614 decision 6); otherwise they are left out. When they see no
// student, the page is "hidden"; a missing student makes it "not-found".

export type FamilyFee =
  | { kind: "fee"; pays: number; why: string }
  | { kind: "no-schedule"; year: number }
  | { kind: "unavailable" }

export type FamilyStudent = {
  lead: Lead
  // False once the lead is Declined or carries a closure mark: read-only.
  open: boolean
  father: string | null
  lastNameFrom: LastNameFrom | null
  previousSchool: LeadPreviousSchool
  // "Name (Relationship)", or null.
  broughtBy: string | null
  // On the interview list with no result yet; or may be registered now (first interview or retake).
  interview: "registered" | "can-register" | "none"
  // Whom a Sibling request after a father's name change compares with.
  compareWith: SiblingPerson | null
  // For staff who may view payments; null otherwise.
  fee: FamilyFee | null
}

export type FamilyCustodian = {
  contactId: string
  // The students on this page who sit on the custodian, in the page's order.
  members: string[]
  // Every lead on the custodian, closed ones too: a change reaches them all,
  // so the sheet names those not on this page and sends every id for the
  // correction's check. Null when they could not be listed or the staff
  // member may not edit: the custodian is then not offered for change.
  children: { id: string; studentName: string; admissionNumber: string }[] | null
}

export type Family =
  // `hidden`: the students in a school the viewer can't see, name and class only. `allSeen` is
  // false when any student is in such a school, including one left out because it is on a custodian
  // of none of the viewer's students.
  | { kind: "family"; students: FamilyStudent[]; custodians: FamilyCustodian[]; hidden: (HiddenChild & { school: School })[]; allSeen: boolean }
  // Every student is in a school the viewer can't see.
  | { kind: "hidden"; schools: School[] }
  | { kind: "not-found" }
  | { kind: "unavailable" }

async function readStudent(leadId: string, permissions: readonly Permission[]) {
  const supabase = await createClient()
  const lead = await getLead(supabase, leadId)
  if (!lead.ok) return lead.error
  const seesFees = permissions.includes("payments.view")
  const [details, interviews, registration, sibling, fee] = await Promise.all([
    getLeadFatherAndSchool(supabase, leadId),
    getLeadInterviews(supabase, leadId),
    getInterviewRegistration(supabase, leadId),
    readSiblingGroup(supabase, leadId, permissions),
    seesFees ? getLeadFee(supabase, leadId) : null,
  ])
  if (!details.ok) return details.error
  const open = !isClosed(lead.data)

  const here = sibling?.members.find((m) => m.here)
  const why = here?.chip.en.text ?? (fee?.ok && fee.data.kind === "fee" && fee.data.discount ? `${fee.data.discount.percent}% off` : "Full fee")
  const student: FamilyStudent = {
    lead: lead.data,
    open,
    father: details.data.fatherFullName,
    lastNameFrom: details.data.lastNameFrom,
    previousSchool: details.data.previousSchool,
    broughtBy: details.data.broughtBy,
    interview:
      open && registration.ok && registration.data !== null
        ? permissions.includes("interviews.record")
          ? "can-register"
          : "none"
        : interviews.ok && interviews.data.some((row) => row.result === null)
          ? "registered"
          : "none",
    compareWith: sibling?.compareWith ?? null,
    fee: !fee
      ? null
      : !fee.ok
        ? { kind: "unavailable" }
        : fee.data.kind === "no-schedule"
          ? { kind: "no-schedule", year: fee.data.year }
          : { kind: "fee", pays: fee.data.schoolFee, why },
  }
  return student
}

export async function readFamily(leadIds: readonly string[], permissions: readonly Permission[]): Promise<Family> {
  const read = await Promise.all(leadIds.map((id) => readStudent(id, permissions)))
  if (read.some((r) => r === "unavailable")) return { kind: "unavailable" }
  // A student read nothing for: in a school the viewer can't see, or missing.
  const unread = leadIds.filter((_, i) => read[i] === "not-found")
  const supabase = await createClient()
  const access = await Promise.all(unread.map((id) => getLeadAccess(supabase, id)))
  if (access.some((a) => !a.ok && a.error === "unavailable")) return { kind: "unavailable" }
  if (access.some((a) => !("school" in a))) return { kind: "not-found" }
  const students = read.filter((r): r is FamilyStudent => typeof r === "object")
  if (students.length === 0) return { kind: "hidden", schools: [...new Set(access.flatMap((a) => ("school" in a ? [a.school] : [])))] }

  // Their names and classes, from the custodians of the students the viewer sees.
  const contacts = [...new Set(students.flatMap((s) => (s.lead.contact ? [s.lead.contact.id] : [])))]
  const named = unread.length === 0 ? [] : await Promise.all(contacts.map((id) => listHiddenChildren(supabase, id)))
  if (named.some((n) => !n.ok)) return { kind: "unavailable" }
  const byId = new Map(named.flatMap((n) => (n.ok ? n.data : [])).map((child) => [child.leadId, child]))
  const hidden = unread.flatMap((id) => {
    const child = byId.get(id)
    return child ? [{ ...child, school: schoolOfClass(child.className) }] : []
  })

  const mayEdit = permissions.includes("leads.edit")
  // A current student may have no custodian (#581): they are in no group.
  const groups = byCustodian(students.flatMap((s) => (s.lead.contact ? [{ contactId: s.lead.contact.id, s }] : [])))
  const custodians = await Promise.all(
    groups.map(async ({ contactId, members }): Promise<FamilyCustodian> => {
      const editable = mayEdit && members.every((m) => m.s.open)
      const children = editable ? await listContactChildren(await createClient(), contactId) : null
      // A student moved to another custodian between the two reads would be shown here but missed by the
      // correction's check: then the custodian is not offered for change until the page is read again.
      const listed = children?.ok ? new Set(children.data.map((c) => c.id)) : null
      const whole = listed !== null && members.every((m) => listed.has(m.s.lead.id))
      return {
        contactId,
        members: members.map((m) => m.s.lead.id),
        children: whole && children?.ok ? children.data.map((c) => ({ id: c.id, studentName: c.studentName, admissionNumber: c.admissionNumber })) : null,
      }
    }),
  )
  return { kind: "family", students, custodians, hidden, allSeen: unread.length === 0 }
}
