"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo } from "react"

import {
  askBeforeLeaving,
  ChangeView,
  EditTableButton,
  EmptyState,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  NameCell,
  PageHeader,
  type RowsPerPage,
  SearchField,
  Select,
  StandardTable,
  type StandardColumn,
  TableStage,
  Tag,
  ToolsRow,
} from "@/components/kit"
import { tzs } from "@/lib/format"
import { admissionMarks, nameMarks } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { formatDate } from "@/lib/school-calendar"
import { schoolOfClass } from "@/lib/school-of-class"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import type { CellValue } from "@/lib/table-board"
import type { PageColumn, SeenRows } from "@/lib/table-page"

import type { TableEditRules } from "../_table/table-edits"
import { TableMoreWithImport } from "../_table/table-import"
import { useTableEdits } from "../_table/use-table-edits"
import { useTableList, useTableState } from "../_table/use-table-page"
import { changesOf, DETAIL_FIELDS, isDetail } from "../student-cells/cells"
import { readDetails } from "../student-cells/read-details"
import { useNameSheet } from "../student-cells/use-name-sheet"
import { cellRefusalText, detailWarning, outOfSightText, tableAnswers } from "../student-cells/words"
import { enrollmentsHref, enrollmentsTable, nextIsOverdue, type BoardRow, type ColumnKey, type EnrollmentsTable } from "./board"
import { saveEnrollmentTable } from "./edit-actions"
import { EnrollmentSheet } from "./enrollment-sheet"
import { enrolmentBlock } from "./enrolment-end"
import { printEnrollments, readEnrollmentsFile } from "./file-actions"
import { planImport, templateSheet } from "./import-plan"
import { recordFromEnrollments } from "./record-link"
import { useEnrolmentEnds } from "./use-enrolment-ends"

// What a sort button says the next press does.
const USUAL = "back to the newest first"
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: USUAL }
const SINCE_SORT_WORDS = { lowest: "oldest first", highest: "newest first", usual: USUAL }
const DUE_SORT_WORDS = { lowest: "soonest first", highest: "latest first", usual: USUAL }

const noun = (n: number) => (n === 1 ? "student" : "students")
const day = (value: CellValue) => (value ? <span className="kit-nowrap">{formatDate(String(value))}</span> : null)
const dayWords = (_: BoardRow, value: CellValue) => (value ? formatDate(String(value)) : "")
const rowLabel = (row: BoardRow) => `${row.studentName}, ${row.admissionNumber}: open the student`
const rowKey = (row: BoardRow) => row.id

// Why a column no one changes here is locked (prototype v6).
const LOCK_WHY: Partial<Record<ColumnKey, string>> = {
  status: "Follows the payments",
  since: "Follows the payments",
  admission: "Given by the system",
  stream: "Changed on the Seats page",
  enrolled_by: "Follows the payments",
  fee: "Follows the class and the discount",
  discount: "Changed on the student’s page",
  paid: "Recorded by the Accountant",
  balance: "Follows the payments",
  next: "Follows the payments",
  due: "Set by the fee schedule",
}

// What the shared edit mode (_table/use-table-edits.tsx) asks of this page, beside the enrolment block.
const beforeCheck: NonNullable<TableEditRules<BoardRow>["beforeCheck"]> = async (rows) => {
  const reads = await readDetails(rows, (row) => row.leadId)
  return ({ row, changes }, key) => ({
    warn: (isDetail(key) && detailWarning(row, key, changes[key].to, { read: reads.get(row.id), drafted: new Set(Object.keys(changes)) })) || undefined,
  })
}
const save: TableEditRules<BoardRow>["save"] = async (rows) => {
  const saved = await saveEnrollmentTable(rows.map(({ row, changes }) => ({ rowId: row.id, leadId: row.leadId, interviewId: null, changes: changesOf(DETAIL_FIELDS, changes) })))
  if (!saved.ok) return saved
  const nameOf = (id: string) => rows.find(({ row }) => row.id === id)?.row.studentName ?? ""
  return {
    ok: true,
    rows: tableAnswers(saved.rows, {
      fields: DETAIL_FIELDS,
      why: (cell) => cellRefusalText(cell, (value) => String(value ?? "Not given")),
      gone: (id, reason) => (reason === "no_access" ? outOfSightText(nameOf(id)) : "This application could not be found. Reload the page."),
    }),
  }
}

/** What edit mode needs to know of the person: whether they hold leads.edit, the schools they see, and what a pressed name opens. */
type Editing = { canEdit: boolean; sees: readonly School[]; openName: (row: BoardRow) => void }

// Each column's look, beside its rules in board.ts. The widths are the first paint's, before the values are measured.
type Look = Omit<StandardColumn<BoardRow>, keyof PageColumn<BoardRow>>

/** The table's columns as they are drawn. */
function tableColumns(
  table: EnrollmentsTable,
  { terms, today, highestFee, canEdit, sees, openName }: { terms: readonly string[]; today: string; highestFee: number } & Editing,
): (StandardColumn<BoardRow> & { key: ColumnKey })[] {
  // A class change goes only to the classes of the schools the person sees, as on the record (ADR 0011).
  const seenClasses = LEAD_CLASSES.filter((className) => sees.includes(schoolOfClass(className)))
  const amount: Look = {
    width: 132,
    align: "end",
    money: true,
    placeholders: ["0", String(highestFee)],
    words: (_, value) => (value === null || value === "" ? "" : tzs(Number(value))),
  }
  const amountCell = (value: CellValue, none?: string) => (value === null || value === "" ? none && <span className="kit-st-none kit-nowrap">{none}</span> : <span className="kit-nowrap">{tzs(Number(value))}</span>)
  const looks: Record<ColumnKey, Look> = {
    status: { width: 140, cell: (_, value) => <Tag tone={value === "Enrolled" ? "ok" : "line"}>{String(value)}</Tag> },
    since: { width: 124, sortWords: SINCE_SORT_WORDS, words: dayWords, cell: (_, value) => day(value) },
    student: {
      width: 236,
      frozen: true,
      sortWords: NAME_SORT_WORDS,
      cell: (row) => <NameCell name={<Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />} closed={row.closure !== null} />,
      // The name saves from its own sheet, at once, never as a draft.
      editor: openName,
    },
    admission: {
      width: 156,
      cell: (row) => (
        <span className="kit-nowrap">
          <Highlight text={row.admissionNumber} marks={admissionMarks(row.admissionNumber, terms)} />
        </span>
      ),
    },
    class: { width: 100, cell: (_, value) => <span className="kit-nowrap">{String(value)}</span>, editOptions: () => seenClasses },
    boarding: { width: 136 },
    stream: { width: 100, noneLast: true },
    gender: { width: 104, noneLast: true },
    enrolled_by: { width: 160, noneLast: true },
    fee: { ...amount, cell: (_, value) => amountCell(value, "No fee schedule") },
    discount: { width: 168 },
    paid: { ...amount, cell: (_, value) => amountCell(value) },
    balance: { ...amount, cell: (_, value) => amountCell(value) },
    next: { width: 128, cell: (_, value) => (value ? String(value) : null) },
    due: {
      width: 120,
      overdue: (row) => nextIsOverdue(row, today),
      sortWords: DUE_SORT_WORDS,
      words: dayWords,
      cell: (_, value) => day(value),
    },
  }
  return table.columns.map((column) => ({
    ...column,
    ...looks[column.key],
    editable: canEdit && (column.key === "student" || isDetail(column.key)),
    lockWhy: LOCK_WHY[column.key],
  }))
}

/**
 * The Enrollments list on the standard table (#825, prototype v6), laid out
 * as Interviews: the whole Enrollment year, searched, filtered, sorted and
 * paged here as staff type. The state is the address, written with
 * replaceState, so nothing goes back to the server until the year changes or
 * a save refreshes the rows.
 *
 * The pencil after Filter turns on edit mode (#827), the same as Interviews'
 * (../_table/use-table-edits.tsx): Student, Class, Day or boarding and Gender
 * change in place for staff who hold leads.edit. A Class or Day or boarding
 * change that would end the student's enrolment is red and can't be saved.
 * Import (#828) puts a file's changes in the table the same way.
 */
export function EnrollmentsBoard({
  year,
  years,
  rows,
  streams,
  hasSchedule,
  today,
  sees,
  permissions,
  savedRows,
  savedView,
}: {
  year: number
  // Each year with how many are on its list, oldest first.
  years: { year: number; count: number }[]
  rows: SeenRows<BoardRow>
  // The names of the year's streams, for the Stream filter.
  streams: readonly string[]
  // Whether the year has a Fee schedule. Without one no payment can hold a seat.
  hasSchedule: boolean
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  // The schools the viewer sees.
  sees: readonly School[]
  permissions: readonly Permission[]
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
}) {
  const router = useRouter()
  const money = permissions.includes("payments.view")
  const table = useMemo(() => enrollmentsTable({ money, streams }), [money, streams])
  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const at = useTableState(table, { savedRows, permissions, href: (next) => enrollmentsHref(table, year, next, null) })
  const { state, terms, set } = at

  const highestFee = useMemo(() => rows.reduce((most, row) => Math.max(most, row.money?.schoolFee ?? 0), 0), [rows])
  const { open: openNameSheet, sheet: nameSheet } = useNameSheet()
  const canEdit = permissions.includes("leads.edit")
  const columns = useMemo(
    () => tableColumns(table, { terms, today, highestFee, canEdit, sees, openName: (row) => openNameSheet({ rowId: row.id, leadId: row.leadId, studentName: row.studentName }) }),
    [table, terms, today, highestFee, canEdit, sees, openNameSheet],
  )
  const { ends, watch, recheck } = useEnrolmentEnds(rows)
  const rules = useMemo(
    (): TableEditRules<BoardRow> => ({
      named: (row) => ({ name: row.studentName, note: row.admissionNumber }),
      check: (row, key) => enrolmentBlock(row, key, ends),
      // Judged together, so changing one lets the other, refused with it, be judged again.
      together: ["class", "boarding"],
      beforeCheck: async (edited) => ((await recheck(edited)) ? null : beforeCheck(edited)),
      save,
    }),
    [ends, recheck],
  )
  const edits = useTableEdits({
    storageKey: `drafts:enrollments:${year}`,
    rows,
    columns,
    rules,
    onStart: () => {
      if (state.open) set({ open: null })
    },
  })
  const { store, refused } = edits.tableProps.edit
  useEffect(() => watch(store, refused), [watch, store, refused])
  const list = useTableList({ at, columns, rows, savedView, keep: edits.keep })
  const { on, clearFilters } = list

  const open = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null
  const search = state.q.trim()

  return (
    <>
      <PageHeader
        title="Enrollments"
        count={rows.length}
        countLabel={`${rows.length} ${noun(rows.length)} for ${year}`}
        more={
          <TableMoreWithImport
            table={table}
            year={year}
            rows={rows}
            state={state}
            shown={list.drawn.map((column) => column.key)}
            exportPath="/staff/enrollments/export"
            printAction={printEnrollments}
            permissions={permissions}
            canImport={edits.canEdit}
            importing={{
              read: readEnrollmentsFile,
              template: templateSheet,
              plan: (records) => planImport(records, { rows, drafts: edits.draftsOf, sees }),
              onImport: edits.put,
            }}
          />
        }
      />
      <TableStage>
        <ToolsRow table>
          <SearchField value={state.q} onChange={(q) => set({ q })} label={`Search the ${year} students by name or Admission Number`} placeholder="Search a name or Admission Number" />
          <Select
            aria-label="Enrollment year"
            prefix="Enrollment year"
            fit
            value={String(year)}
            options={years.map((each) => ({ value: String(each.year), label: String(each.year), hint: `· ${each.count} ${noun(each.count)}` }))}
            onValueChange={(value) => {
              // With changes waiting, another year asks Save, Discard or Keep editing first.
              const to = enrollmentsHref(table, Number(value))
              if (!askBeforeLeaving(to)) router.push(to)
            }}
          />
          <ChangeView {...list.changeView} />
          <FilterGroupsMenu title="Filter students by" {...list.filterMenu} />
          {edits.canEdit && <EditTableButton {...edits.pencil} />}
        </ToolsRow>

        {edits.panel}
        {nameSheet}

        {on.length > 0 && <FilterLine filters={on} onClear={clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {list.matchWords}
        </p>

        <StandardTable
          {...list.tableProps}
          label={`Enrollments for ${year}`}
          rowKey={rowKey}
          today={today}
          {...edits.tableProps}
          onOpen={(row) => set({ open: row.id })}
          rowLabel={rowLabel}
          openKey={state.open}
          empty={
            <EmptyState
              illustration="search"
              title={
                rows.length === 0
                  ? `No one is enrolled or holding a seat for ${year} yet.${hasSchedule ? "" : ` There is no fee schedule for ${year}.`}`
                  : search
                    ? `No one matching “${search}” is on the ${year} list${on.length ? " with these filters" : ""}.`
                    : "No students match these filters."
              }
              clear={rows.length > 0 ? list.clearLinks : undefined}
            />
          }
        />
      </TableStage>

      <EnrollmentSheet row={open} year={year} money={money} fullRecordHref={(row) => recordFromEnrollments(row.leadId, enrollmentsHref(table, year, { ...state, open: null }, null))} onClose={() => set({ open: null })} />
    </>
  )
}
