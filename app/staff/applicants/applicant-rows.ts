import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { nextStep, nextStepText } from "@/lib/lead-next-step"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { listAssigneesOf, listYearAssignees } from "@/lib/services/applicant-assignees"
import { listLinkedApplicants, listYearApplicants, type ApplicantListItem } from "@/lib/services/applicant-list"
import { listNextStepFacts, NEXT_STEP_INPUTS_PER_REQUEST, type NextStepFacts } from "@/lib/services/lead-next-steps"
import type { SiblingFollowUp } from "@/lib/services/leads"
import type { Result } from "@/lib/services/result"
import type { StaffMember } from "@/lib/services/staff-auth"

import { closedState } from "./[id]/closed-state"
import { dueOf, type ApplicantRow } from "./board"

// The Applicants table's rows, read once for the page, Export and Print
// (#819), under the person's own row-level security: the applicants of the
// schools they see.

/** Which applicants: a year's, or the list a link names, whole, whatever years it spans. */
export type ApplicantsWanted = {
  year: number
  importBatchId?: string
  /** A Sibling follow-up count from Reports, with the applicants it names. */
  sibling?: { kind: SiblingFollowUp; ids: readonly string[] }
}

export async function readApplicantRows(
  supabase: SupabaseClient,
  staff: Pick<StaffMember, "permissions">,
  { year, importBatchId, sibling }: ApplicantsWanted,
): Promise<Result<{ rows: ApplicantRow[]; stepsRead: boolean }, "unavailable">> {
  // The parents are read only for someone who may see them on the list.
  const options = { parents: staff.permissions.includes("leads.export") }
  const link = importBatchId ? { importBatchId } : sibling ? { leadIds: sibling.ids } : null
  const [list, yearAssignees] = await Promise.all([
    link ? listLinkedApplicants(supabase, link, options) : listYearApplicants(supabase, year, options),
    link ? null : listYearAssignees(supabase, year),
  ])
  if (!list.ok) return list
  if (yearAssignees && !yearAssignees.ok) return yearAssignees

  // The next step and the open follow-up of every open applicant, in calls of the most one takes, beside a link's assignees.
  const open = list.data.filter((applicant) => !applicant.closed).map((applicant) => applicant.id)
  const chunks: string[][] = []
  for (let at = 0; at < open.length; at += NEXT_STEP_INPUTS_PER_REQUEST) chunks.push(open.slice(at, at + NEXT_STEP_INPUTS_PER_REQUEST))
  const [assignees, read] = await Promise.all([
    yearAssignees ?? listAssigneesOf(supabase, list.data.map((applicant) => applicant.id)),
    Promise.all(chunks.map((ids) => listNextStepFacts(supabase, ids))),
  ])
  if (!assignees.ok) return assignees
  const facts = new Map<string, NextStepFacts>()
  for (const answer of read) if (answer.ok) for (const [id, each] of answer.data) facts.set(id, each)
  const unread = new Set(chunks.flatMap((ids, at) => (read[at].ok ? [] : ids)))

  const named = sibling && new Set(sibling.ids)
  const today = tanzaniaToday()
  const canMarkAgreement = staff.permissions.includes("agreements.mark")
  const rows = list.data.map((applicant) =>
    applicantRow(applicant, {
      facts: facts.get(applicant.id) ?? null,
      stepUnread: unread.has(applicant.id),
      assignee: assignees.data.get(applicant.id) ?? null,
      sibling: named?.has(applicant.id) ? sibling!.kind : null,
      today,
      canMarkAgreement,
    }),
  )
  return { ok: true, data: { rows, stepsRead: unread.size === 0 } }
}

export function applicantRow(
  applicant: ApplicantListItem,
  {
    facts,
    today,
    canMarkAgreement,
    ...rest
  }: Pick<ApplicantRow, "assignee" | "sibling" | "stepUnread"> & { facts: NextStepFacts | null; today: string; canMarkAgreement: boolean },
): ApplicantRow {
  const step = facts ? nextStep({ ...facts, today }) : null
  const followUpOn = facts?.followUps?.dueOn ?? null
  const closed = applicant.closed ? { text: closedState(applicant), declined: applicant.status === "Declined" } : null
  return {
    id: applicant.id,
    admissionNumber: applicant.admissionNumber,
    studentName: applicant.studentName,
    className: applicant.className,
    dayOrBoarding: applicant.dayOrBoarding,
    gender: applicant.gender,
    status: closed?.text ?? applicant.status,
    leadStatus: applicant.status,
    closure: applicant.closure,
    closed,
    appliedOn: tanzaniaToday(new Date(applicant.createdAt)),
    createdAt: applicant.createdAt,
    referralCode: applicant.referralCode,
    importBatchId: applicant.importBatchId,
    nextStep: step && step.kind !== "closed" ? nextStepText(step, formatDate, { canMarkAgreement }).title : null,
    followUpOn,
    due: dueOf(followUpOn, today),
    tags: [applicant.initiallyDeclined && "Initially declined", applicant.returningFamily && "Returning family", applicant.importBatchId && "Imported"].filter(
      (tag): tag is string => typeof tag === "string",
    ),
    // In capitals, as every name shows.
    parent: applicant.parent?.name.toUpperCase() ?? null,
    parentMobile: applicant.parent?.phone ?? null,
    whatsapp: applicant.parent?.whatsapp ?? null,
    ...rest,
  }
}
