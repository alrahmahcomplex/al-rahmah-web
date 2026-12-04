"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useMemo, useSyncExternalStore, type ReactNode } from "react"

import {
  Card,
  ChipPanel,
  ChipPicker,
  ChoicesPanel,
  ColumnHeader,
  DateChoice,
  DatePanel,
  EmptyState,
  FilterGroupsMenu,
  Highlight,
  ListFoot,
  PageHeader,
  parseRows,
  RowsChip,
  SearchField,
  Select,
  StickyTools,
  Table,
  Tag,
  TextLink,
  ValuePanel,
  type FilterChoice,
  type RowsPerPage,
  type TableColumn,
} from "@/components/kit"
import { listedValues, pickedValues, pickFrom, pickWords } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import type { InterviewFeeStatus } from "@/lib/services/interviews"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"

import {
  admissionMarks,
  interviewsHref,
  nameMarks,
  narrowed,
  nextSort,
  pageCount,
  pageKeeping,
  pageOf,
  parseBoard,
  passes,
  RESULT_FILTERS,
  searchTerms,
  sortRows,
  type BoardRow,
  type BoardState,
  type FilterKey,
  type InterviewResultFilter,
  type SentFilter,
  type SortKey,
} from "./board"
import { LIST_ROWS_COOKIE, readCookie, sidebarCookie } from "../shell-cookies"
import { InterviewSheet } from "./interview-sheet"
import { recordFromInterviews } from "./record-link"
import "./interviews.css"
import { ResultTag } from "./result-tag"
import { useSendMany } from "./send-many"

const RESULT_CHOICES: { value: InterviewResultFilter; label: string }[] = [
  { value: "none", label: "No result yet" },
  { value: "Passed", label: "Passed" },
  { value: "Conditional", label: "Conditional" },
  { value: "Failed", label: "Failed" },
]
const FEE_CHOICES: { value: InterviewFeeStatus; label: string }[] = [
  { value: "Paid", label: "Paid" },
  { value: "Not Paid", label: "Not Paid" },
]
const SENT_CHOICES: { value: SentFilter; label: string }[] = [
  { value: "sent", label: "Sent" },
  { value: "not-sent", label: "Not sent" },
]

// What the Student column's sort button says the next press does.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }

// The columns filtered by the tick-box value list (#666 decision 12): each row's value, "" for none, and what "Filtered by" counts them as.
type ValueKey = "sn" | "student" | "score"
const VALUE_COLUMNS: Record<ValueKey, { label: string; noun: string; value: (row: BoardRow) => string; show?: (value: string) => string; none?: string }> = {
  sn: { label: "S/N", noun: "numbers", value: (row) => String(row.serialNumber) },
  student: { label: "Student", noun: "students", value: (row) => row.studentName },
  score: { label: "Score", noun: "scores", value: (row) => (row.score === null ? "" : String(row.score)), show: (value) => `${value}%`, none: "No score yet" },
}

const CLASS_HINT = "You can select multiple classes."
const RESULT_HINT = "You can select multiple results."

/** What the Class box says: the one class picked, or how many. */
const classSummary = (picked: readonly string[]) => (picked.length === 1 ? picked[0] : `${picked.length} classes`)

// Told when the Rows chip saves a new rows per page in its cookie.
const rowsSaved = new Set<() => void>()
const onRowsSaved = (listener: () => void) => {
  rowsSaved.add(listener)
  return () => {
    rowsSaved.delete(listener)
  }
}

/**
 * The Interviews list (prototype 1MpUKuX27V6pc1CS1z1URz v5; filters, toolbar
 * and table reworked in XmeNSdGyrZk4HWkgc7nJnW v11): the whole enrollment
 * year, searched, filtered, sorted and paged here as staff type. The state is
 * the address, written with replaceState, so nothing goes back to the server
 * until the year changes or a save refreshes the rows.
 */
export function InterviewsBoard({
  year,
  years,
  rows,
  today,
  canRecord,
  canMarkFee,
  canSend,
  savedRows,
}: {
  year: number
  // Each year with its number of registrations, oldest first.
  years: { year: number; count: number }[]
  rows: BoardRow[]
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  canRecord: boolean
  canMarkFee: boolean
  // Whether the viewer may send results, so ready rows can be ticked to send by SMS.
  canSend: boolean
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
}) {
  const router = useRouter()
  const params = useSearchParams()
  // The cookie as the browser holds it now, so a list Back brings from the router's cache (with an older savedRows)
  // still shows what was picked last; the server's value only for the first paint.
  const rowsHere = useSyncExternalStore(onRowsSaved, () => parseRows(readCookie(document.cookie, LIST_ROWS_COOKIE)) ?? savedRows, () => savedRows)
  const state = parseBoard(params, rowsHere)
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  const many = useSendMany(rows)

  const set = (changes: Partial<BoardState>) => {
    // A new search or filter starts at the first page.
    const page = "page" in changes ? changes.page! : changes.open !== undefined || changes.sort !== undefined ? state.page : 1
    const next = { ...state, ...changes, page }
    // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
    window.history.replaceState(null, "", interviewsHref(year, next, null))
  }

  const shown = useMemo(() => sortRows(rows.filter((row) => passes(row, state, terms)), state.sort), [rows, state, terms])
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)

  // A new rows per page keeps the first row on screen in view, and this computer remembers it.
  const setRows = (next: RowsPerPage) => {
    document.cookie = sidebarCookie(LIST_ROWS_COOKIE, String(next))
    set({ rows: next, page: pageKeeping(from, next) })
    rowsSaved.forEach((listener) => listener())
  }
  const count = (key: FilterKey, test: (row: BoardRow) => boolean) => rows.filter((row) => passes(row, state, terms, key) && test(row)).length

  // The chips show every class, always, so they never move, and carry no
  // numbers (the owner's picks on the prototype's questions 2 and 3); the
  // lists under the column names keep theirs.
  const chips = {
    classes: LEAD_CLASSES.map((name): FilterChoice => ({ value: name, label: name })),
    result: RESULT_CHOICES,
    fee: FEE_CHOICES,
    sent: SENT_CHOICES,
  }
  const choices = {
    result: RESULT_CHOICES.map((c): FilterChoice => ({ ...c, count: count("result", (row) => (c.value === "none" ? row.result === null : row.result === c.value)) })),
    fee: FEE_CHOICES.map((c): FilterChoice => ({ ...c, count: count("fee", (row) => row.feeStatus === c.value) })),
    sent: SENT_CHOICES.map((c): FilterChoice => ({ ...c, count: count("sent", (row) => (c.value === "sent") === (row.sentOn !== null)) })),
  }
  const pickedClasses = [...state.classes].sort((a, b) => LEAD_CLASSES.indexOf(a) - LEAD_CLASSES.indexOf(b))
  const setClasses = (value: string[]) => set({ classes: value as LeadClass[] })
  const setResult = (value: string[]) => set({ result: RESULT_FILTERS.filter((each) => value.includes(each)) })
  const setFee = (value: string) => set({ fee: value as InterviewFeeStatus | "" })
  const setSent = (value: string) => set({ sent: value as SentFilter | "" })
  // Each value column's list: the values of the rows the other filters leave, and any it has picked.
  const listed = (key: ValueKey) => listedValues(rows.filter((row) => passes(row, state, terms, key)).map(VALUE_COLUMNS[key].value), state[key])
  const lists = { sn: listed("sn"), student: listed("student"), score: listed("score") }
  // Each value column's values in the whole year, so a pick means the same rows whatever else is on.
  const wholes = useMemo(
    () => ({
      sn: [...new Set(rows.map(VALUE_COLUMNS.sn.value))],
      student: [...new Set(rows.map(VALUE_COLUMNS.student.value))],
      score: [...new Set(rows.map(VALUE_COLUMNS.score.value))],
    }),
    [rows],
  )
  const said = (key: ValueKey, value: string) => {
    const column = VALUE_COLUMNS[key]
    return value === "" ? (column.none ?? "") : (column.show?.(value) ?? value)
  }
  const valueWords = (key: ValueKey) => {
    const pick = state[key]
    return pick && `${VALUE_COLUMNS[key].label}: ${pickWords(pick, lists[key], VALUE_COLUMNS[key].noun, (value) => said(key, value))}`
  }
  const valuePanel = (key: ValueKey, clearLabel: string) => ({
    on: state[key] !== null,
    draw: (close: () => void) => (
      <ValuePanel
        label={VALUE_COLUMNS[key].label}
        values={lists[key]}
        value={pickedValues(state[key], lists[key])}
        onChange={(picked) => {
          const change: Partial<BoardState> = {}
          change[key] = pickFrom(picked, lists[key], wholes[key], state[key])
          set(change)
        }}
        show={(value) => (value === "" ? <span className="iv-quiet">{said(key, value)}</span> : said(key, value))}
        text={(value) => said(key, value)}
        clearLabel={clearLabel}
        onDone={close}
      />
    ),
  })
  const clearFilters = () => set({ date: "", classes: [], result: [], fee: "", sent: "", sn: null, student: null, score: null })
  // The Filter menu's reset clears only the menu's own groups.
  const clearMenu = () => set({ result: [], fee: "", sent: "" })

  const on = [
    valueWords("sn"),
    state.date && `Registered ${formatDate(state.date)}`,
    valueWords("student"),
    pickedClasses.length > 0 && pickedClasses.join(", "),
    state.result.length > 0 && RESULT_CHOICES.filter((c) => state.result.includes(c.value)).map((c) => c.label).join(", "),
    valueWords("score"),
    state.fee,
    state.sent && `Result ${state.sent === "sent" ? "sent" : "not sent"}`,
  ].filter(Boolean) as string[]

  const sortOf = (key: SortKey) => (state.sort?.key === key ? state.sort.dir : null)
  const ariaSort = (key: SortKey) => {
    const dir = sortOf(key) ?? (state.sort === null && key === "sn" ? "desc" : null)
    return dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined
  }
  const header = (
    label: string,
    key: SortKey,
    filter?: { on: boolean; wide?: boolean; draw: (close: () => void) => ReactNode },
    sortWords?: typeof NAME_SORT_WORDS,
  ) => (
    <ColumnHeader
      label={label}
      sort={sortOf(key)}
      onSort={() => set({ sort: nextSort(state.sort, key) })}
      filter={filter?.draw}
      filterOn={filter?.on}
      filterWide={filter?.wide}
      sortWords={sortWords}
    />
  )

  // Fixed widths, so the headings never move; Student takes the rest (prototype XmeNSdGyrZk4HWkgc7nJnW v9).
  const columns: TableColumn<BoardRow>[] = [
    { header: header("S/N", "sn", valuePanel("sn", "Show every S/N")), name: "S/N", width: 64, ariaSort: ariaSort("sn"), cell: (row) => <span data-column="sn" className="iv-sn">{row.serialNumber}</span> },
    {
      name: "Registered",
      width: 120,
      header: header("Registered", "registered", {
        on: state.date !== "",
        wide: true,
        draw: (close) => (
          <DatePanel
            value={state.date}
            today={today}
            onPick={(day) => {
              set({ date: day })
              close()
            }}
          />
        ),
      }),
      ariaSort: ariaSort("registered"),
      cell: (row) => <span className="iv-nowrap">{formatDate(row.registeredOn)}</span>,
    },
    {
      // The name, and its Admission Number under it; the whole row opens the sheet. It sorts A to Z, Z to A, then back to the newest first, and filters on its name.
      name: "Student",
      header: header("Student", "name", valuePanel("student", "Show every student"), NAME_SORT_WORDS),
      ariaSort: ariaSort("name"),
      rowHeader: true,
      cell: (row) => (
        <span className="iv-student">
          <span className="iv-student-top">
            <span className="iv-name" data-closed={row.closed ? "" : undefined}>
              <Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />
            </span>
            {row.closed && <Tag tone={row.closed.declined ? "bad" : "line"}>{row.closed.text}</Tag>}
          </span>
          <span className="iv-adm">
            <Highlight text={row.admissionNumber} marks={admissionMarks(row.admissionNumber, terms)} />
          </span>
        </span>
      ),
    },
    {
      name: "Class",
      width: 92,
      header: header("Class", "class", {
        on: state.classes.length > 0,
        wide: true,
        draw: (close) => (
          <ChipPanel label="Class" hint={CLASS_HINT} options={chips.classes} value={pickedClasses} onChange={setClasses} clearLabel="Show every class" onDone={close} />
        ),
      }),
      ariaSort: ariaSort("class"),
      cell: (row) => <span data-column="class" className="iv-nowrap">{row.className}</span>,
    },
    {
      name: "Result",
      width: 120,
      header: header("Result", "result", {
        on: state.result.length > 0,
        draw: (close) => (
          <ChoicesPanel label="Result" many options={choices.result} value={state.result} onChange={setResult} clearLabel="Clear the Result filter" onDone={close} />
        ),
      }),
      ariaSort: ariaSort("result"),
      cell: (row) => (row.result === null ? <span className="iv-quiet iv-nowrap">No result yet</span> : <ResultTag result={row.result} />),
    },
    {
      name: "Score",
      width: 76,
      header: header("Score", "score", valuePanel("score", "Show every score")),
      ariaSort: ariaSort("score"),
      align: "end",
      cell: (row) => (row.score === null ? <span className="iv-quiet">–</span> : `${row.score}%`),
    },
    {
      name: "Interview fee",
      width: 120,
      header: header("Interview fee", "fee", {
        on: state.fee !== "",
        draw: (close) => (
          <ChoicesPanel
            label="Interview fee"
            options={choices.fee}
            value={state.fee}
            onChange={(v) => (setFee(v), close())}
            clearLabel="Clear the Interview fee filter"
            onDone={close}
          />
        ),
      }),
      ariaSort: ariaSort("fee"),
      cell: (row) => (
        <span data-column="fee">
          <Tag tone={row.feeStatus === "Paid" ? "ok" : "wait"}>{row.feeStatus}</Tag>
        </span>
      ),
    },
    {
      name: "Result sent",
      width: 120,
      header: header("Result sent", "sent", {
        on: state.sent !== "",
        draw: (close) => (
          <ChoicesPanel
            label="Result sent"
            options={choices.sent}
            value={state.sent}
            onChange={(v) => (setSent(v), close())}
            clearLabel="Clear the Result sent filter"
            onDone={close}
          />
        ),
      }),
      ariaSort: ariaSort("sent"),
      cell: (row) => (
        <span data-column="sent" className="iv-nowrap">
          {many.sentCell(row) ?? (row.sentOn && formatDate(row.sentOn))}
        </span>
      ),
    },
  ]

  const open = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null
  const matching = narrowed(state)
  const search = state.q.trim()

  return (
    <>
      <PageHeader title="Interviews" count={rows.length} countLabel={`${rows.length} ${rows.length === 1 ? "interview" : "interviews"} for ${year}`} />
      <div className="iv-stack">
        <StickyTools>
          <div className="iv-toolbar">
            <SearchField
              value={state.q}
              onChange={(q) => set({ q })}
              label={`Search the ${year} interviews by name or Admission Number`}
              placeholder="Search a name or Admission Number"
              className="iv-search"
            />
            <Select
              aria-label="Enrollment year"
              prefix="Enrollment year"
              className="iv-year"
              value={String(year)}
              options={years.map((each) => ({ value: String(each.year), label: String(each.year), hint: `· ${each.count} ${each.count === 1 ? "interview" : "interviews"}` }))}
              onValueChange={(value) => router.push(interviewsHref(Number(value)))}
            />
            <ChipPicker
              label="Class"
              hint={CLASS_HINT}
              options={chips.classes}
              value={pickedClasses}
              onChange={setClasses}
              summary={classSummary}
              clearLabel="Show every class"
            />
            <DateChoice label="Registered on" value={state.date} onChange={(date) => set({ date })} formatDay={formatDate} today={today} />
            <FilterGroupsMenu
              title="Filter interviews by"
              onClear={clearMenu}
              groups={[
                { key: "result", label: "Result", hint: RESULT_HINT, many: true, look: "grid", wideFirst: 2, options: chips.result, value: state.result, onChange: setResult },
                { key: "fee", label: "Interview fee", look: "grid", options: chips.fee, value: state.fee, onChange: setFee },
                { key: "sent", label: "Result sent", look: "grid", options: chips.sent, value: state.sent, onChange: setSent },
              ]}
            />
          </div>

          {on.length > 0 && (
            <p className="iv-fline">
              Filtered by <b>{on.join(" · ")}</b>
              <TextLink onClick={clearFilters}>Clear filters</TextLink>
            </p>
          )}
          <p className="sr-only" aria-live="polite">
            {matching ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : ""}
          </p>
        </StickyTools>

        {canSend && many.bar}

        {/* The headings stay with rows or without, and stay in view as the rows scroll (v5, v9). */}
        <Card role={shown.length === 0 ? "status" : undefined}>
          <Table
            label={`Interviews for ${year}`}
            columns={columns}
            rows={pageRows}
            rowKey={(row) => row.id}
            onOpen={(row) => set({ open: row.id })}
            rowLabel={(row) => `${row.studentName}, ${row.admissionNumber}, S/N ${row.serialNumber}: open the interview`}
            sticky
            minWidth={canSend ? 948 : 900}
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
                hint={rows.length > 0 && search ? "Check the spelling, or search by the Admission Number." : undefined}
                action={
                  rows.length > 0 && (
                    <span className="iv-acts">
                      {search && <TextLink onClick={() => set({ q: "" })}>Clear the search</TextLink>}
                      {on.length > 0 && <TextLink onClick={clearFilters}>Clear filters</TextLink>}
                    </span>
                  )
                }
              />
            }
          />
        </Card>
        {shown.length > 0 && (
          <ListFoot
            summary={
              <>
                Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{shown.length}</b> {matching ? `matching ${shown.length === 1 ? "interview" : "interviews"}` : shown.length === 1 ? "interview" : "interviews"}
              </>
            }
            pagination={{
              label: "Interview pages",
              page,
              pageCount: pageCount(shown.length, state.rows),
              onPage: (each) => {
                set({ page: each })
                document.querySelector("[data-stage-scroll]")?.scrollTo({ top: 0 })
              },
              previousLabel: "Previous page",
              nextLabel: "Next page",
              pageLabel: (each) => `Page ${each}`,
            }}
          />
        )}
      </div>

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
