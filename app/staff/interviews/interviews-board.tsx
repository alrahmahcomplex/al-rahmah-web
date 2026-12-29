"use client"

import { useRouter } from "next/navigation"
import { useMemo, type ReactNode } from "react"

import {
  askBeforeLeaving,
  type CellGetter,
  ChangeView,
  EditTableButton,
  EmptyState,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  NameCell,
  PageHeader,
  ResultTag,
  type RowsPerPage,
  SearchField,
  Select,
  StandardTable,
  type StandardColumn,
  TableStage,
  Tag,
  ToolsRow,
} from "@/components/kit"
import { admissionMarks, nameMarks } from "@/lib/list-board"
import { schoolOfClass } from "@/lib/school-of-class"
import { formatDate } from "@/lib/school-calendar"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import type { CellValue } from "@/lib/table-board"
import type { SeenRows } from "@/lib/table-page"

import type { TableEditRules } from "../_table/table-edits"
import { useTableEdits } from "../_table/use-table-edits"
import { useTableList, useTableState } from "../_table/use-table-page"
import { readDetails } from "../student-cells/read-details"
import { useNameSheet } from "../student-cells/use-name-sheet"
import { tableAnswers } from "../student-cells/words"
import { INTERVIEW_COLUMNS, INTERVIEWS_TABLE, interviewsHref, type BoardRow, type ColumnKey } from "./board"
import { saveInterviewCells } from "./edit-actions"
import { changeWarning, goneText, refusalText } from "./edit-words"
import { InterviewSheet } from "./interview-sheet"
import { MoreActions } from "./more-actions"
import { recordFromInterviews } from "./record-link"
import { afterEdit, askFirst, blockedWhy, cellChanges, checkCell, CELL_FIELDS, interviewedBounds } from "./rules"
import { useSendMany } from "./send-many"

// What each person may change (spec #794, Interviews columns), from their permissions.
export type InterviewEditRights = {
  // leads.edit: Student, Gender, Class and Day or boarding.
  details: boolean
  // interviews.record: Interviewed, Result and Score.
  results: boolean
  // interview_payments.record: Interview fee.
  fee: boolean
}

const DETAIL_KEYS: readonly ColumnKey[] = ["student", "gender", "class", "boarding"]
const RESULT_KEYS: readonly ColumnKey[] = ["interviewed", "result", "score"]
// Why a column no one changes here is locked (prototype v10).
const LOCK_WHY: Partial<Record<ColumnKey, string>> = {
  sn: "Given at registration",
  registered: "The day the S/N was given",
  admission: "Given by the system",
  status: "Closed and reopened on the record",
  sent: "Set when the result is sent by SMS",
}

function mayEdit(key: ColumnKey, rights: InterviewEditRights): boolean {
  if (DETAIL_KEYS.includes(key)) return rights.details
  if (RESULT_KEYS.includes(key)) return rights.results
  return key === "fee" && rights.fee
}

// What the shared edit mode (_table/use-table-edits.tsx) asks of this page.
const editRules = (today: string): TableEditRules<BoardRow> => ({
  check: (row, key, get) => checkCell(row, key, get, today),
  afterEdit: (row, key, to, get) => afterEdit(row, key, to, get, today),
  together: RESULT_KEYS,
  named: (row) => ({ name: row.studentName, note: `S/N ${row.serialNumber}` }),
  beforeCheck: async (rows) => {
    const reads = await readDetails(rows, (row) => row.leadId)
    return ({ row, changes }, key) => ({
      warn: changeWarning(row, key as ColumnKey, changes[key].to, { read: reads.get(row.id), drafted: new Set(Object.keys(changes)) }) ?? undefined,
    })
  },
  save: async (rows) => {
    const saved = await saveInterviewCells(rows.map(({ row, changes }) => ({ rowId: row.id, leadId: row.leadId, interviewId: row.id, changes: cellChanges(changes) })))
    if (!saved.ok) return saved
    const nameOf = (id: string) => rows.find(({ row }) => row.id === id)?.row.studentName ?? ""
    return { ok: true, rows: tableAnswers(saved.rows, { fields: CELL_FIELDS, why: refusalText, gone: (id, reason) => goneText(nameOf(id), reason) }) }
  },
})

// What the Student column's sort button says the next press does.
const NAME_SORT_WORDS = {
  lowest: "A to Z",
  highest: "Z to A",
  usual: "back to the newest first",
}

const quiet = (words: string) => <span className="kit-st-none">{words}</span>
const day = (value: CellValue) => <span className="kit-nowrap">{formatDate(String(value))}</span>
const dayWords = (none: string) => (_: BoardRow, value: CellValue) => (value ? formatDate(String(value)) : none)
const rowLabel = (row: BoardRow) => `${row.studentName}, ${row.admissionNumber}, S/N ${row.serialNumber}: open the interview`
const rowKey = (row: BoardRow) => row.id

// Each column's look, beside its rules in board.ts. The widths are the first paint's, before the values are measured.
type Look = Omit<StandardColumn<BoardRow>, keyof (typeof INTERVIEW_COLUMNS)[number]>

/** The Interviews columns as the table draws them. */
function tableColumns({
  terms,
  today,
  count,
  sentCell,
  rights,
  sees,
  openName,
}: {
  terms: readonly string[]
  today: string
  count: number
  sentCell: (row: BoardRow) => ReactNode
  rights: InterviewEditRights
  sees: readonly School[]
  openName: (row: BoardRow) => void
}): (StandardColumn<BoardRow> & { key: ColumnKey })[] {
  // A class change goes only to the classes of the schools the person sees, as on the record (ADR 0011).
  const seenClasses = LEAD_CLASSES.filter((className) => sees.includes(schoolOfClass(className)))
  const looks: Record<ColumnKey, Look> = {
    sn: {
      width: 64,
      placeholders: ["1", String(Math.max(count, 1))],
      cell: (row) => <span className="kit-strong">{row.serialNumber}</span>,
    },
    registered: {
      width: 124,
      dayBounds: { max: today },
      words: dayWords(""),
      cell: (_, value) => day(value),
    },
    student: {
      width: 236,
      frozen: true,
      sortWords: NAME_SORT_WORDS,
      cell: (row) => <NameCell name={<Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />} closed={!!row.closed} />,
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
    status: {
      width: 168,
      cell: (row) => (row.closed ? <Tag tone={row.closed.declined ? "bad" : "line"}>{row.closed.text}</Tag> : quiet("Open")),
    },
    gender: {
      width: 104,
      noneLast: true,
    },
    class: {
      width: 100,
      cell: (_, value) => <span className="kit-nowrap">{String(value)}</span>,
      editOptions: () => seenClasses,
    },
    boarding: { width: 136 },
    interviewed: {
      width: 124,
      dayBounds: { max: today },
      words: dayWords("Not yet"),
      cell: (_, value) => (value ? day(value) : quiet("Not yet")),
      editBounds: (row) => interviewedBounds(row, today),
    },
    result: {
      width: 124,
      editNone: "No result yet",
      askFirst: (row, to, get) => askFirst("result", row, to, get),
      cell: (_, value) => (value === null ? <span className="kit-st-none kit-nowrap">No result yet</span> : <ResultTag result={value as NonNullable<BoardRow["result"]>} />),
    },
    score: {
      width: 84,
      align: "end",
      placeholders: ["0", "100"],
      words: (_, value) => (value === null || value === "" ? "–" : `${value}%`),
      cell: (_, value) => (value === null || value === "" ? quiet("–") : `${value}%`),
    },
    fee: {
      width: 128,
      cell: (_, value) => <Tag tone={value === "Paid" ? "ok" : "wait"}>{String(value)}</Tag>,
    },
    sent: {
      width: 124,
      words: (row) => (row.sentOn ? formatDate(row.sentOn) : "Not sent"),
      cell: (row) => sentCell(row) ?? (row.sentOn ? day(row.sentOn) : quiet("Not sent")),
    },
  }
  return INTERVIEW_COLUMNS.map((column) => ({
    ...column,
    ...looks[column.key],
    editable: mayEdit(column.key, rights),
    lockWhy: LOCK_WHY[column.key],
    blockedWhy: CELL_FIELDS[column.key] ? (row: BoardRow, get: CellGetter) => blockedWhy(column.key, row, get) : undefined,
  }))
}

/**
 * The Interviews list on the standard table (spec #794, prototype v10; #811,
 * prototype v35): the
 * whole enrollment year, searched, filtered, sorted and paged here as staff
 * type. Each column sorts and filters by its type from its heading; Change
 * view picks the columns, and in edit mode staff set their widths, their
 * order and the rows' height by hand, all kept on this computer. The state is
 * the address,
 * written with replaceState, so nothing goes back to the server until the
 * year changes or a save refreshes the rows.
 *
 * The pencil after Filter turns on edit mode (#799, laptops only, for staff
 * who may change a column): cells change in place, wait as drafts in the
 * tab's session storage, and save together after the Save check
 * (../_table/use-table-edits.tsx). The rules are the page's own (rules.ts).
 */
export function InterviewsBoard({
  year,
  years,
  rows,
  today,
  canRecord,
  canMarkFee,
  canSend,
  rights,
  sees,
  savedRows,
  savedView,
}: {
  year: number
  // Each year with its number of registrations, oldest first.
  years: { year: number; count: number }[]
  rows: SeenRows<BoardRow>
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  canRecord: boolean
  canMarkFee: boolean
  // Whether the viewer may send results, so ready rows can be ticked to send by SMS.
  canSend: boolean
  // What the viewer may change in edit mode.
  rights: InterviewEditRights
  // The schools the viewer sees.
  sees: readonly School[]
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
}) {
  const router = useRouter()
  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const at = useTableState(INTERVIEWS_TABLE, { savedRows, href: (next) => interviewsHref(year, next, null) })
  const { state, terms, set } = at
  const many = useSendMany(rows)

  const { open: openNameSheet, sheet: nameSheet } = useNameSheet()
  const columns = useMemo(
    () =>
      tableColumns({
        terms,
        today,
        count: rows.length,
        sentCell: many.sentCell,
        rights,
        sees,
        openName: (row) => openNameSheet({ rowId: row.id, leadId: row.leadId, studentName: row.studentName }),
      }),
    [terms, today, rows.length, many.sentCell, rights, sees, openNameSheet],
  )
  const rules = useMemo(() => editRules(today), [today])
  const edits = useTableEdits({
    // One year's changes, kept in this tab until saved or discarded.
    storageKey: `drafts:interviews:${year}`,
    rows,
    columns,
    rules,
    // Results go only from saved values: the ticks clear, and the sheet closes.
    onStart: () => {
      many.clear()
      if (state.open) set({ open: null })
    },
  })
  const { editing } = edits
  const list = useTableList({ at, columns, rows, savedView, keep: edits.keep })
  const { on, clearFilters } = list

  const open = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null
  const search = state.q.trim()

  return (
    <>
      <PageHeader
        title="Interviews"
        count={rows.length}
        countLabel={`${rows.length} ${rows.length === 1 ? "interview" : "interviews"} for ${year}`}
        more={
          <MoreActions
            year={year}
            rows={rows}
            state={state}
            shown={list.drawn.map((column) => column.key)}
            canImport={edits.canEdit}
            mayEdit={(key) => mayEdit(key, rights)}
            sees={sees}
            today={today}
            drafts={edits.draftsOf}
            onImport={edits.put}
          />
        }
      />
      <TableStage>
        <ToolsRow table>
          <SearchField
            value={state.q}
            onChange={(q) => set({ q })}
            label={`Search the ${year} interviews by name or Admission Number`}
            placeholder="Search a name or Admission Number"
          />
          <Select
            aria-label="Enrollment year"
            prefix="Enrollment year"
            fit
            value={String(year)}
            options={years.map((each) => ({
              value: String(each.year),
              label: String(each.year),
              hint: `· ${each.count} ${each.count === 1 ? "interview" : "interviews"}`,
            }))}
            onValueChange={(value) => {
              // With changes waiting, another year asks Save, Discard or Keep editing first.
              const to = interviewsHref(Number(value))
              if (!askBeforeLeaving(to)) router.push(to)
            }}
          />
          <ChangeView {...list.changeView} />
          <FilterGroupsMenu title="Filter interviews by" {...list.filterMenu} />
          {edits.canEdit && <EditTableButton {...edits.pencil} disabled={many.busy && !editing} />}
        </ToolsRow>

        {edits.panel}
        {nameSheet}

        {on.length > 0 && <FilterLine filters={on} onClear={clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {list.matchWords}
        </p>

        {canSend && !editing && many.bar}

        <StandardTable
          {...list.tableProps}
          label={`Interviews for ${year}`}
          rowKey={rowKey}
          today={today}
          onOpen={(row) => set({ open: row.id })}
          {...edits.tableProps}
          rowLabel={rowLabel}
          openKey={state.open}
          pick={canSend ? many.pick : undefined}
          empty={
            <EmptyState
              illustration="search"
              title={
                rows.length === 0
                  ? `No one is registered for interview for ${year} yet.`
                  : search
                    ? `No one matching “${search}” is on the ${year} list${on.length ? " with these filters" : ""}.`
                    : "No interviews match these filters."
              }
              clear={rows.length > 0 ? list.clearLinks : undefined}
            />
          }
        />
      </TableStage>

      {canSend && many.sheet}

      <InterviewSheet
        row={open}
        canRecord={canRecord}
        canMarkFee={canMarkFee}
        fullRecordHref={(row) => recordFromInterviews(row.leadId, interviewsHref(year, { ...state, open: null }, null))}
        onClose={() => set({ open: null })}
      />
    </>
  )
}
