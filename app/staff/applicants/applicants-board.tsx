"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"

import {
  ChangeView,
  CodeText,
  EmptyState,
  FilterGroupsMenu,
  FilterLine,
  FoldingButton,
  Highlight,
  NameCell,
  PageHeader,
  type RowsPerPage,
  SearchField,
  Select,
  StandardTable,
  type StandardColumn,
  StatusChip,
  StatusLine,
  TableStage,
  Tag,
  toast,
  ToolsRow,
} from "@/components/kit"
import { admissionMarks, nameMarks } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { formatDate } from "@/lib/school-calendar"
import type { AssignableStaff } from "@/lib/services/applicant-assignees"
import type { LeadClass, LeadStatus } from "@/lib/services/leads"
import type { FilterNames, SeenRows, TableState } from "@/lib/table-page"

import { TableMore, type MoreItem } from "../_table/table-more"
import { useTableList, useTableState } from "../_table/use-table-page"
import { ApplicantSheet, type SheetApplicant } from "./applicant-sheet"
import { APPLICANT_COLUMNS, applicantsHref, applicantsTable, isLinkList, type ApplicantRow, type ColumnKey } from "./board"
import { printApplicants } from "./file-actions"
import { FullDataSheet } from "./full-data-sheet"
import { ImportSheet } from "./import-sheet"
import { recordFromApplicants } from "./record-link"
import { assignApplicantAction, loadApplicantSheet } from "./sheet-actions"
import type { ApplicantSheetAnswer } from "./sheet-view"

// What a sort button says the next press does.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const NUMBER_SORT_WORDS = { lowest: "lowest first", highest: "highest first", usual: "back to the newest first" }
const APPLIED_SORT_WORDS = { lowest: "oldest first", highest: "newest first", usual: "back to the newest first" }
const FOLLOW_UP_SORT_WORDS = { lowest: "soonest first", highest: "latest first", usual: "back to the newest first" }

const LOST: ApplicantSheetAnswer = { status: "failed" }
const REGISTER_HREF = "/staff/check-in/new"

const quiet = (words: string) => <span className="kit-st-none kit-nowrap">{words}</span>
const day = (date: string) => <span className="kit-nowrap">{formatDate(date)}</span>
const rowKey = (row: ApplicantRow) => row.id
const rowLabel = (row: ApplicantRow) => `${row.studentName}, ${row.admissionNumber}: open the applicant`

// Each column's look, beside its rules in board.ts. The widths are the first paint's, before the values are measured.
type Look = Omit<StandardColumn<ApplicantRow>, keyof (typeof APPLICANT_COLUMNS)[number]>

/** The Applicants columns as the table draws them. */
export function tableColumns(terms: readonly string[], today: string): (StandardColumn<ApplicantRow> & { key: ColumnKey })[] {
  const looks: Record<ColumnKey, Look> = {
    applied: {
      width: 124,
      sortWords: APPLIED_SORT_WORDS,
      dayBounds: { max: today },
      words: (row) => formatDate(row.appliedOn),
      cell: (row) => day(row.appliedOn),
    },
    student: {
      width: 236,
      frozen: true,
      sortWords: NAME_SORT_WORDS,
      cell: (row) => <NameCell name={<Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />} closed={!!row.closed} />,
    },
    admission: {
      width: 156,
      sortWords: NUMBER_SORT_WORDS,
      cell: (row) => (
        <span className="kit-nowrap">
          <Highlight text={row.admissionNumber} marks={admissionMarks(row.admissionNumber, terms)} />
        </span>
      ),
    },
    class: { width: 100, cell: (row) => <span className="kit-nowrap">{row.className}</span> },
    boarding: { width: 136 },
    gender: { width: 104, noneLast: true },
    parent: { width: 200, sortWords: NAME_SORT_WORDS },
    parent_mobile: { width: 156, sortWords: NUMBER_SORT_WORDS, cell: (_, value) => (value ? <span className="kit-nowrap">{value}</span> : quiet("None")) },
    whatsapp: { width: 156, sortWords: NUMBER_SORT_WORDS, cell: (_, value) => (value ? <span className="kit-nowrap">{value}</span> : quiet("Same as mobile")) },
    status: {
      width: 168,
      cell: (row) => (row.closed ? <Tag tone={row.closed.declined ? "bad" : "line"}>{row.closed.text}</Tag> : <StatusChip status={row.leadStatus} />),
    },
    referral: {
      width: 112,
      sortWords: NAME_SORT_WORDS,
      cell: (row) => (row.referralCode ? <CodeText className="kit-nowrap">{row.referralCode}</CodeText> : quiet("None")),
    },
    // A next step or follow-up that couldn't be read says nothing: the line above the list tells why.
    next: { width: 180, sortWords: NAME_SORT_WORDS, cell: (row) => row.nextStep ?? (row.stepUnread ? null : quiet("No next step")) },
    followup: {
      width: 124,
      sortWords: FOLLOW_UP_SORT_WORDS,
      words: (row) => (row.followUpOn ? formatDate(row.followUpOn) : row.stepUnread ? "" : "None"),
      cell: (row) => (row.followUpOn ? day(row.followUpOn) : row.stepUnread ? null : quiet("None")),
    },
    due: {
      width: 108,
      noneLast: true,
      cell: (row) => (row.due === "Overdue" ? <Tag tone="bad">Overdue</Tag> : (row.due ?? (row.stepUnread ? null : quiet("None")))),
    },
    assignee: { width: 160, sortWords: NAME_SORT_WORDS },
  }
  return APPLICANT_COLUMNS.map((column) => ({ ...column, ...looks[column.key] }))
}

/**
 * The Applicants list on the standard table (#819), laid out as Interviews
 * is: the whole enrollment year, searched, filtered, sorted and paged here as
 * staff type. The state is the address, written with replaceState, so nothing
 * goes back to the server until the year changes, a link's list is left or a
 * save refreshes the rows. A row opens the applicant's side sheet.
 */
export function ApplicantsBoard({
  year,
  years,
  rows,
  yearCount,
  today,
  savedRows,
  savedView,
  permissions,
  filterNames,
  stepsMissing,
  assignable,
  canImport,
  canRegister,
  canExportFull,
  exportYears,
  staffName,
}: {
  year: number
  // Each year with its number of applicants, oldest first.
  years: { year: number; count: number }[]
  rows: SeenRows<ApplicantRow>
  // How many applicants the year has, when the rows are only a link's list.
  yearCount: number
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
  permissions: readonly Permission[]
  // What "Filtered by" calls the import the list shows.
  filterNames: FilterNames
  // The next steps could not all be worked out.
  stepsMissing: boolean
  // The staff the signed-in person may assign; null without leads.assign.
  // Each with the classes their role sees: an applicant offers only those who see its class (ADR 0011).
  assignable: AssignableStaff[] | null
  canImport: boolean
  canRegister: boolean
  // Export full data: the Super Admin's.
  canExportFull: boolean
  exportYears: number[]
  staffName: string
}) {
  const router = useRouter()
  const table = applicantsTable(permissions)
  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const address = useTableState(table, { savedRows, href: (next) => applicantsHref(year, next, null), permissions })
  const { state, terms } = address
  // A link's list (one import, a Reports count) holds only its own rows: leaving it asks the server for the year's.
  const linkList = isLinkList(state.own)
  const set = (changes: Partial<TableState>) => {
    if (linkList && changes.own && !isLinkList(changes.own)) router.push(applicantsHref(year, { ...state, ...changes, page: 1, open: null }, null))
    else address.set(changes)
  }

  const more = useRef<HTMLButtonElement>(null)
  const [sheet, setSheet] = useState<"import" | "full" | null>(null)
  const columns = useMemo(() => tableColumns(terms, today), [terms, today])
  const list = useTableList({ at: { ...address, set }, columns, rows, savedView, filterNames })
  const { on } = list

  // ---------- the side sheet ----------

  // The open applicant is the address's (`open`); its record is read when it opens, and again after a change.
  const openId = state.open
  const openRow = openId ? (rows.find((row) => row.id === openId) ?? null) : null
  // The staff who may be assigned an applicant in this class.
  const seeing = (className: LeadClass) => assignable?.filter((each) => each.classes.includes(className)) ?? null
  // A sibling opened from the sheet may be in another year, so not in the rows.
  const [member, setMember] = useState<SheetApplicant | null>(null)
  const [answer, setAnswer] = useState<{ id: string; answer: ApplicantSheetAnswer } | null>(null)
  const asked = useRef(0)
  // The applicant open now, for answers that come back after the sheet moved on.
  const openNow = useRef(openId)
  useEffect(() => {
    openNow.current = openId
  }, [openId])
  const applicantOf = (row: ApplicantRow): SheetApplicant => ({ id: row.id, studentName: row.studentName, status: row.leadStatus, closure: row.closure, tags: row.tags })
  // The record read for the open applicant, once it has come.
  const view = answer && answer.id === openId && answer.answer.status === "ready" ? answer.answer.view : null
  // A sibling from another year is not in the rows: what the sheet's own read says stands in, so a saved or shared address opens it too.
  const sheetApplicant = openRow
    ? applicantOf(openRow)
    : member?.id === openId
      ? member
      : view
        ? { id: view.id, studentName: view.studentName, status: view.status, closure: view.closure }
        : null

  // Reads the open applicant. A call for anyone else (a save that finished after the sheet moved on)
  // does nothing, so it never cancels the open applicant's own read.
  const read = (id: string) => {
    if (id !== openNow.current) return Promise.resolve()
    const ask = ++asked.current
    return loadApplicantSheet(id)
      .catch(() => LOST)
      .then((found) => {
        // A later read wins, and only the applicant still open takes an answer.
        if (ask === asked.current && id === openNow.current) setAnswer({ id, answer: found })
      })
  }
  // The sheet opens from the address too (a shared address, Back): read what it names.
  useEffect(() => {
    if (openId) void read(openId)
    // Only a different applicant asks again; a change in the sheet reads it itself.
  }, [openId])
  const show = (applicant: SheetApplicant) => {
    if (!rows.some((row) => row.id === applicant.id)) setMember(applicant)
    set({ open: applicant.id })
  }

  // After a change made in the sheet: the applicant again, and the list.
  async function reloadSheet() {
    // The applicant open now: another may have opened while the change was saving.
    if (openNow.current) await read(openNow.current)
    router.refresh()
  }

  async function assign(staffId: string | null) {
    const id = openId
    if (!id) return
    const answer = await assignApplicantAction(id, staffId)
    if (!answer.ok) {
      toast(answer.message, { tone: "bad" })
      return
    }
    if (answer.changed) toast(staffId ? `Assigned to ${assignable?.find((each) => each.id === staffId)?.name ?? "them"}` : "Not assigned now")
    // The sheet reads it again (a sibling from another year has no row), and the list.
    // Read again only if it is still the applicant open: another may have opened meanwhile.
    if (openNow.current === id) await read(id)
    router.refresh()
  }

  const items: MoreItem[] = [
    ...(canImport ? [{ icon: "upload" as const, label: "Import", onClick: () => setSheet("import") }] : []),
    "export",
    "print",
    ...(canExportFull ? [{ icon: "download" as const, label: "Export full data", onClick: () => setSheet("full") }] : []),
  ]
  const search = state.q.trim()
  const listHref = applicantsHref(year, { ...state, open: null }, null)

  return (
    <>
      <PageHeader
        title="Applicants"
        count={rows.length}
        countLabel={`${rows.length} ${rows.length === 1 ? "applicant" : "applicants"} ${linkList ? "on this list" : `for ${year}`}`}
        more={
          <TableMore
            table={table}
            year={year}
            rows={rows}
            wholeCount={linkList ? yearCount : rows.length}
            state={state}
            shown={list.drawn.map((column) => column.key)}
            items={items}
            exportPath="/staff/applicants/export"
            printAction={printApplicants}
            permissions={permissions}
            buttonRef={more}
          />
        }
        actions={canRegister && <FoldingButton href={REGISTER_HREF} label="Register students" size="small" />}
      />
      <TableStage>
        {stepsMissing && <StatusLine>Some next steps could not be worked out. Try again in a moment.</StatusLine>}
        <ToolsRow table>
          <SearchField
            value={state.q}
            onChange={(q) => set({ q })}
            label={`Search the ${year} applicants by name or Admission Number`}
            placeholder="Search a name or Admission Number"
          />
          <Select
            aria-label="Enrollment year"
            prefix="Enrollment year"
            fit
            value={String(year)}
            options={years.map((each) => ({ value: String(each.year), label: String(each.year), hint: `· ${each.count} ${each.count === 1 ? "applicant" : "applicants"}` }))}
            onValueChange={(value) => router.push(applicantsHref(Number(value)))}
          />
          <ChangeView {...list.changeView} />
          <FilterGroupsMenu title="Filter applicants by" {...list.filterMenu} />
        </ToolsRow>

        {on.length > 0 && <FilterLine filters={on} onClear={list.clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {list.matchWords}
        </p>

        <StandardTable
          {...list.tableProps}
          label={`Applicants for ${year}`}
          rowKey={rowKey}
          today={today}
          onOpen={(row) => show(applicantOf(row))}
          rowLabel={rowLabel}
          openKey={state.open}
          empty={
            <EmptyState
              illustration="search"
              title={
                rows.length === 0 && !linkList
                  ? `No one has applied for ${year} yet.`
                  : search
                    ? `No one matching “${search}” is on the ${year} list${on.length ? " with these filters" : ""}.`
                    : "No applicants match these filters."
              }
              hint={rows.length > 0 && search ? "Check the spelling, or search by the Admission Number." : undefined}
              clear={rows.length > 0 || linkList ? list.clearLinks : undefined}
            />
          }
        />
      </TableStage>

      <ApplicantSheet
        applicant={sheetApplicant}
        answer={answer && answer.id === openId ? answer.answer : null}
        open={sheetApplicant !== null}
        onOpenChange={(next) => {
          if (!next) set({ open: null })
        }}
        onChanged={reloadSheet}
        onOpenMember={(each) => show({ id: each.leadId, studentName: each.studentName, status: each.status as LeadStatus, closure: null })}
        fullRecordHref={(id) => recordFromApplicants(id, listHref)}
        assignee={
          openRow
            ? { current: openRow.assignee, staff: openRow.closed ? null : seeing(openRow.className), onAssign: assign }
            : view
              ? { current: view.assignee, staff: view.open ? seeing(view.className) : null, onAssign: assign }
              : null
        }
      />
      {canImport && <ImportSheet staffName={staffName} open={sheet === "import"} onOpenChange={(open) => setSheet(open ? "import" : null)} finalFocus={more} />}
      {canExportFull && (
        <FullDataSheet
          key={year}
          open={sheet === "full"}
          onOpenChange={(open) => setSheet(open ? "full" : null)}
          finalFocus={more}
          shownIds={list.shown.map((row) => row.id)}
          years={exportYears}
          defaultYear={exportYears.includes(year) ? year : undefined}
        />
      )}
    </>
  )
}
