import type { Metadata } from "next"
import { cookies } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { nextStep, nextStepText } from "@/lib/lead-next-step"
import { matchesNameOrAdmission, parseYear, searchTerms } from "@/lib/list-board"
import { currentAdmissionYear, enrollmentYears, formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { listAssignableStaff, listAssigneesOf, listYearAssignees } from "@/lib/services/applicant-assignees"
import { listApplicantKeys, listLinkedApplicants, listSiblingFollowUpIds, listYearApplicants, yearOfApplicants } from "@/lib/services/applicant-list"
import { listNextStepFacts, NEXT_STEP_INPUTS_PER_REQUEST, type NextStepFacts } from "@/lib/services/lead-next-steps"
import { countLeadsByYear, type SiblingFollowUp } from "@/lib/services/leads"
import { getStudentImport } from "@/lib/services/student-import"
import { createClient } from "@/utils/supabase/server"

import { mayRegister } from "../../check-in/new/permissions"
import { NoAccessPage } from "../../no-access/no-access-page"
import { accessNeeds, opensStudentPage } from "../../no-access/needs"
import { requireStaff } from "../../session"
import { LIST_ROWS_COOKIE } from "../../shell-cookies"
import { ApplicantsBoard } from "../applicants-board"
import "../../interviews/interviews.css"
import "../applicants.css"
import { parseBoard, type ApplicantRow } from "../board"
import { exportOptions } from "../export/options"

// The Sibling follow-up lists behind a payments.view count.
const FEE_FOLLOW_UPS: readonly SiblingFollowUp[] = ["kept_ten", "no_full", "fee_edit_needed"]

export const metadata: Metadata = {
  title: pageTitle("Applicants"),
}

const WHEN = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Dar_es_Salaam",
})

// Earlier years the year list offers, before this one: older applicants stay one pick away.
const EARLIER_YEARS = 3

/**
 * Every applicant of an enrollment year, newest first, searched, filtered
 * and sorted in the browser, as Interviews is (prototype
 * D7FoCbSoow7QWMMDAf1MVf v5, the standard list page). The server reads the
 * year, and the two lists only a link from elsewhere asks for: one import's
 * applicants and a Sibling follow-up count from Reports, each whole, whatever
 * years it spans. A link's year box shows the latest year among them; a search
 * from elsewhere opens the year most of its matches are in; otherwise the
 * current admission year. The rest of the address is the list's.
 */
export default async function ApplicantsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) {
    return (
      <NoAccessPage
        title="Applicants"
        thing="applicants"
        page="applicants"
        needs={accessNeeds(staff)}
        unavailable={<UnavailableNote />}
      />
    )
  }

  const asked = await searchParams
  const first = (key: string) => {
    const value = asked[key]
    return Array.isArray(value) ? value[0] : value
  }
  // The server reads only the links' filters (import, sibling, q); the column picks are the list's own.
  const linked = parseBoard({ get: (key) => first(key) ?? null, getAll: () => [] })
  // The fee counts' lists need payments.view, as their counts do.
  const sibling = linked.sibling && FEE_FOLLOW_UPS.includes(linked.sibling) && !staff.permissions.includes("payments.view") ? null : linked.sibling

  const supabase = await createClient()
  const siblingIds = sibling ? await listSiblingFollowUpIds(supabase, sibling) : null
  if (siblingIds && !siblingIds.ok) return <Unavailable />

  let year = parseYear(first("year"))
  if (year === undefined && (linked.importBatch || siblingIds)) {
    const found = await yearOfApplicants(supabase, linked.importBatch ? { importBatchId: linked.importBatch } : { leadIds: siblingIds?.ok ? siblingIds.data : [] })
    if (!found.ok) return <Unavailable />
    year = found.data ?? undefined
  } else if (year === undefined && linked.q.trim()) {
    // A search from elsewhere (the top bar's Open in Applicants, an older link): the year most of its
    // matches are in, matched by the list's own rules (lib/list-board.ts).
    const keys = await listApplicantKeys(supabase)
    const terms = searchTerms(linked.q)
    if (keys.ok) year = mostCommonYear(keys.data.filter((key) => matchesNameOrAdmission(key, terms)).map((key) => key.enrollmentYear))
  }
  const thisYear = year ?? currentAdmissionYear()
  const today = tanzaniaToday()
  // The year list's years: the year on show is offered even when it has no applicants, so the list always says which one is open.
  const current = currentAdmissionYear(today)
  const offered = [...new Set([...Array.from({ length: EARLIER_YEARS }, (_, i) => current - EARLIER_YEARS + i), ...enrollmentYears(), thisYear])].sort((a, b) => a - b)

  // A link's list is whole, whatever years it spans; otherwise the year's applicants. Everything
  // that needs only the year is read beside the list.
  const link = linked.importBatch ? { importBatchId: linked.importBatch } : siblingIds?.ok ? { leadIds: siblingIds.data } : null
  const [list, assignable, batch, yearAssignees, counts] = await Promise.all([
    link ? listLinkedApplicants(supabase, link) : listYearApplicants(supabase, thisYear),
    staff.permissions.includes("leads.assign") ? listAssignableStaff(supabase) : null,
    linked.importBatch ? getStudentImport(supabase, linked.importBatch) : null,
    link ? null : listYearAssignees(supabase, thisYear),
    countLeadsByYear(supabase, offered),
  ])
  if (!list.ok || (yearAssignees && !yearAssignees.ok)) return <Unavailable />

  // The next step and the open follow-up of every open applicant, in calls of the most one takes,
  // beside a link's assignees.
  const open = list.data.filter((applicant) => !applicant.closed).map((applicant) => applicant.id)
  const chunks: string[][] = []
  for (let at = 0; at < open.length; at += NEXT_STEP_INPUTS_PER_REQUEST) chunks.push(open.slice(at, at + NEXT_STEP_INPUTS_PER_REQUEST))
  const [assignees, read] = await Promise.all([
    yearAssignees ?? listAssigneesOf(supabase, list.data.map((applicant) => applicant.id)),
    Promise.all(chunks.map((ids) => listNextStepFacts(supabase, ids))),
  ])
  if (!assignees.ok) return <Unavailable />
  const facts = new Map<string, NextStepFacts>()
  const stepsRead = read.every((answer) => answer.ok)
  for (const answer of read) if (answer.ok) for (const [id, each] of answer.data) facts.set(id, each)

  const canMarkAgreement = staff.permissions.includes("agreements.mark")
  const rows: ApplicantRow[] = list.data.map((applicant) => {
    const fact = facts.get(applicant.id)
    const step = fact ? nextStep({ ...fact, today }) : null
    return {
      id: applicant.id,
      admissionNumber: applicant.admissionNumber,
      studentName: applicant.studentName,
      className: applicant.className,
      dayOrBoarding: applicant.dayOrBoarding,
      status: applicant.status,
      // Declined shows in the Status column; an Inactive or Archived mark beside the name.
      closed: applicant.closed ? { text: applicant.closure ?? "", declined: applicant.status === "Declined" } : null,
      appliedOn: tanzaniaToday(new Date(applicant.createdAt)),
      createdAt: applicant.createdAt,
      referralCode: applicant.referralCode,
      importBatchId: applicant.importBatchId,
      nextStep: step && step.kind !== "closed" ? nextStepText(step, formatDate, { canMarkAgreement }).title : null,
      followUpOn: fact?.followUps?.dueOn ?? null,
      assignee: assignees.data.get(applicant.id) ?? null,
      tags: [
        applicant.initiallyDeclined && "Initially declined",
        applicant.returningFamily && "Returning family",
        applicant.importBatchId && "Imported",
      ].filter((tag): tag is string => typeof tag === "string"),
    }
  })

  const years = offered
    .map((each) => ({ year: each, count: each === thisYear && !link ? rows.length : counts.ok ? (counts.data.byYear[each] ?? 0) : 0 }))
    .filter((each) => each.count > 0 || each.year === thisYear || enrollmentYears().includes(each.year))

  const importLabel = !linked.importBatch
    ? null
    : batch?.ok && batch.data
      ? `Applicants created by the import of ${batch.data.fileName} on ${WHEN.format(new Date(batch.data.importedAt))}${batch.data.importedBy ? ` by ${batch.data.importedBy}` : ""}`
      : "Applicants created by an import that can't be found"

  return (
    <ApplicantsBoard
      year={thisYear}
      years={years}
      rows={rows}
      today={today}
      savedRows={parseRows((await cookies()).get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      siblingIds={siblingIds?.ok ? siblingIds.data : null}
      importLabel={importLabel}
      stepsMissing={!stepsRead}
      assignable={assignable?.ok ? assignable.data : null}
      canImport={staff.permissions.includes("leads.import")}
      staffName={staff.name}
      exportOptions={exportOptions(staff)}
      exportYears={enrollmentYears()}
      canRegister={mayRegister(staff.permissions)}
    />
  )
}

// The year most of these are in; the latest of those that tie. Undefined for none.
function mostCommonYear(years: readonly number[]): number | undefined {
  const counts = new Map<number, number>()
  for (const year of years) counts.set(year, (counts.get(year) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0]
}

function Unavailable() {
  return (
    <>
      <PageHeader title="Applicants" />
      <UnavailableNote />
    </>
  )
}

function UnavailableNote() {
  return (
    <Note tone="bad" role="alert">
      Applicants could not be loaded. Try again in a moment.
    </Note>
  )
}
