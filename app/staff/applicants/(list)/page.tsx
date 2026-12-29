import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE, listViewCookie } from "@/components/kit/shell/cookies"
import { matchesNameOrAdmission, parseYear, searchTerms } from "@/lib/list-board"
import { currentAdmissionYear, enrollmentYears, tanzaniaToday } from "@/lib/school-calendar"
import { listAssignableStaff, listAssigneeNames } from "@/lib/services/applicant-assignees"
import { listApplicantKeys, listSiblingFollowUpIds, yearOfApplicants } from "@/lib/services/applicant-list"
import { countLeadsByYear, type SiblingFollowUp } from "@/lib/services/leads"
import { parseTableState } from "@/lib/table-page"
import { createClient } from "@/utils/supabase/server"

import { seenRows } from "../../_table/seen-rows"
import { mayRegister } from "../../check-in/new/permissions"
import { NoAccessPage } from "../../no-access/no-access-page"
import { accessNeeds, opensStudentPage, schoolsSeen } from "../../no-access/needs"
import { requireStaff } from "../../session"
import { readApplicantRows } from "../applicant-rows"
import { ApplicantsBoard } from "../applicants-board"
import "../applicants.css"
import { applicantsTable, draftsKey, movedAddress, oldAssignees } from "../board"
import { readImportName } from "../import-name"

// Edit mode saves through a Server Action of this page, which stops starting
// students at 45 seconds (student-cells/save.ts).
export const maxDuration = 60

export const metadata: Metadata = {
  title: pageTitle("Applicants"),
}

// Earlier years the year list offers, before this one: older applicants stay one pick away.
const EARLIER_YEARS = 3

/**
 * Every applicant of an enrollment year, newest first, searched, filtered
 * and sorted in the browser on the standard table (#819). The server reads the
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

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) for (const each of [value ?? []].flat()) params.append(key, each)
  const supabase = await createClient()
  // An older address names its assignees by id; the column filters by name.
  const names = await listAssigneeNames(supabase, oldAssignees(params)?.filter((id) => id !== "none") ?? [])
  if (!names.ok) return <Unavailable />
  const moved = movedAddress(params, staff.permissions, names.data)
  if (moved) redirect(moved)

  const table = applicantsTable(staff.permissions)
  // The server reads only the links' filters (import, sibling, q); the column filters are the list's own.
  const { own, q } = parseTableState(table, params)
  const kind = own.sibling as SiblingFollowUp | undefined
  const siblingIds = kind ? await listSiblingFollowUpIds(supabase, kind) : null
  if (siblingIds && !siblingIds.ok) return <Unavailable />
  const sibling = kind && siblingIds ? { kind, ids: siblingIds.data } : undefined
  const linked = !!own.import || !!sibling

  let year = parseYear(params.get("year") ?? undefined)
  if (year === undefined && linked) {
    const found = await yearOfApplicants(supabase, own.import ? { importBatchId: own.import } : { leadIds: sibling?.ids ?? [] })
    if (!found.ok) return <Unavailable />
    year = found.data ?? undefined
  } else if (year === undefined && q.trim()) {
    // A search from elsewhere (the top bar's Open in Applicants, an older link): the year most of its
    // matches are in, matched by the list's own rules (lib/list-board.ts).
    const keys = await listApplicantKeys(supabase)
    const terms = searchTerms(q)
    if (keys.ok) year = mostCommonYear(keys.data.filter((key) => matchesNameOrAdmission(key, terms)).map((key) => key.enrollmentYear))
  }
  const thisYear = year ?? currentAdmissionYear()
  const today = tanzaniaToday()
  // The year list's years: the year on show is offered even when it has no applicants, so the list always says which one is open.
  const current = currentAdmissionYear(today)
  const offered = [...new Set([...Array.from({ length: EARLIER_YEARS }, (_, i) => current - EARLIER_YEARS + i), ...enrollmentYears(), thisYear])].sort((a, b) => a - b)

  const [read, assignable, filterNames, counts] = await Promise.all([
    readApplicantRows(supabase, staff, { year: thisYear, importBatchId: own.import, sibling }),
    staff.permissions.includes("leads.assign") ? listAssignableStaff(supabase) : null,
    readImportName(supabase, own),
    countLeadsByYear(supabase, offered),
  ])
  if (!read.ok) return <Unavailable />
  const { rows, stepsRead } = read.data

  const countOf = (each: number) => (each === thisYear && !linked ? rows.length : counts.ok ? (counts.data.byYear[each] ?? 0) : 0)
  const years = offered.map((each) => ({ year: each, count: countOf(each) })).filter((each) => each.count > 0 || each.year === thisYear || enrollmentYears().includes(each.year))
  const jar = await cookies()

  return (
    <ApplicantsBoard
      year={thisYear}
      years={years}
      rows={seenRows(table, staff, rows)}
      yearCount={countOf(thisYear)}
      draftsKey={draftsKey(thisYear, own)}
      sees={schoolsSeen(staff)}
      today={today}
      savedRows={parseRows(jar.get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      savedView={jar.get(listViewCookie(table.viewKey ?? table.key))?.value}
      permissions={staff.permissions}
      filterNames={filterNames}
      stepsMissing={!stepsRead}
      assignable={assignable?.ok ? assignable.data : null}
      canImport={staff.permissions.includes("leads.import")}
      canRegister={mayRegister(staff.permissions)}
      canExportFull={staff.superAdmin}
      exportYears={enrollmentYears()}
      staffName={staff.name}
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
