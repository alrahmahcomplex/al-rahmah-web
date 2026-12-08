"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import {
  ButtonLink,
  Card,
  ColumnHeader,
  DatePanel,
  EmptyState,
  FilterGroupsMenu,
  Highlight,
  KeyValueList,
  ListFoot,
  parseRows,
  RowsChip,
  SearchField,
  Section,
  Select,
  Sheet,
  StatusChip,
  StickyTools,
  Table,
  TextLink,
  ValuePanel,
  type FilterChoice,
  type RowsPerPage,
  type TableColumn,
} from "@/components/kit"
import { admissionMarks, listedValues, nameMarks, nextSort, pageCount, pageKeeping, pageOf, pickedValues, pickFrom, pickWords, searchTerms, type ValuePick } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import { LEAD_STATUSES } from "@/lib/services/leads"

import { LIST_ROWS_COOKIE, readCookie, sidebarCookie } from "../../shell-cookies"
import { tzs } from "../discount-outcome"
import { displayPhone } from "../phone-shown"
import {
  agentRecordHref,
  FEE_VALUES,
  narrowed,
  orderValues,
  parseStudents,
  passes,
  sortStudents,
  VALUE_OF,
  type SortKey,
  type StudentRow,
  type StudentsState,
  type ValueKey,
} from "./students-board"

const WHEN = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Dar_es_Salaam" })

const MANY_HINT = "You can select multiple."
const STATUS_CHOICES: FilterChoice[] = LEAD_STATUSES.map((status) => ({ value: status, label: status }))
const FEE_CHOICES: FilterChoice[] = FEE_VALUES.map((value) => ({ value, label: value }))

// What a sort button says the next press does.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const DATE_SORT_WORDS = { lowest: "oldest first", highest: "newest first", usual: "back to the newest first" }
const CLASS_SORT_WORDS = { lowest: "lowest first", highest: "highest first", usual: "back to the newest first" }

const VALUE_COLUMNS: Record<ValueKey, { label: string; noun: string; clear: string }> = {
  name: { label: "Student", noun: "names", clear: "Show every student" },
  class: { label: "Class", noun: "classes", clear: "Show every class" },
  status: { label: "Status", noun: "statuses", clear: "Show every status" },
  fee: { label: "Interview fee", noun: "answers", clear: "Show paid and not paid" },
}

// Told when the Rows chip saves a new rows per page in its cookie.
const rowsSaved = new Set<() => void>()
const onRowsSaved = (listener: () => void) => {
  rowsSaved.add(listener)
  return () => {
    rowsSaved.delete(listener)
  }
}

/**
 * The agent's students for one admission year (#670, spec #666 decisions
 * 20–22, prototype v8), straight under the key facts with no heading:
 * search, the Enrollment year box and Filter, then the table, where every
 * column sorts and filters. A row opens a short sheet whose Open full record
 * goes to the student. Students in a school the caller can't see are a
 * quiet count under the table.
 */
export function AgentStudents({
  agentId,
  year,
  years,
  rows,
  anyStudents,
  hidden,
  today,
  savedRows,
}: {
  agentId: string
  year: number
  // The year box's years, newest first, each with its students.
  years: { year: number; count: number }[]
  rows: StudentRow[]
  // Whether the agent has a student the caller sees, in any year.
  anyStudents: boolean
  // Students in a school the caller can't see: in the year, or in every year when there are none to see.
  hidden: number
  today: string
  savedRows: RowsPerPage
}) {
  const router = useRouter()
  const params = useSearchParams()
  const rowsHere = useSyncExternalStore(onRowsSaved, () => parseRows(readCookie(document.cookie, LIST_ROWS_COOKIE)) ?? savedRows, () => savedRows)
  const state = useMemo(() => parseStudents(params, rowsHere), [params, rowsHere])
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  // The year stays in the address only when it was asked for, so a shared link keeps it.
  const askedYear = params.get("year") ? year : null

  const set = (changes: Partial<StudentsState>) => {
    // A new search or filter starts at the first page.
    const page = "page" in changes ? changes.page! : changes.open !== undefined || changes.sort !== undefined ? state.page : 1
    window.history.replaceState(null, "", agentRecordHref(agentId, askedYear, { ...state, ...changes, page }, null))
  }

  const shown = useMemo(() => sortStudents(rows.filter((row) => passes(row, state, terms)), state.sort), [rows, state, terms])
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)
  const setRows = (next: RowsPerPage) => {
    document.cookie = sidebarCookie(LIST_ROWS_COOKIE, String(next))
    set({ rows: next, page: pageKeeping(from, next) })
    rowsSaved.forEach((listener) => listener())
  }

  // Each value column's list: the values of the rows the other filters leave, and any it has picked.
  const listed = (key: ValueKey) => orderValues(key, listedValues(rows.filter((row) => passes(row, state, terms, key)).map(VALUE_OF[key]), state[key]))
  const lists = { name: listed("name"), class: listed("class"), status: listed("status"), fee: listed("fee") }
  const wholes = useMemo(
    () => ({
      name: [...new Set(rows.map(VALUE_OF.name))],
      class: [...new Set(rows.map(VALUE_OF.class))],
      status: [...LEAD_STATUSES],
      fee: [...FEE_VALUES],
    }),
    [rows],
  )
  const setPick = (key: ValueKey, pick: ValuePick | null) => {
    const change: Partial<StudentsState> = {}
    change[key] = pick
    set(change)
  }
  const valuePanel = (key: ValueKey, close: () => void) => {
    const column = VALUE_COLUMNS[key]
    return (
      <ValuePanel
        label={column.label}
        values={lists[key]}
        value={pickedValues(state[key], lists[key])}
        onChange={(picked) => setPick(key, pickFrom(picked, lists[key], wholes[key], state[key]))}
        clearLabel={column.clear}
        onDone={close}
      />
    )
  }
  // The Filter menu's Status and Interview fee chips are the same picks as their columns' lists: none picked is All.
  const menuValue = (key: "status" | "fee") => {
    const picked = pickedValues(state[key], wholes[key])
    return picked === null || picked.length === wholes[key].length ? [] : picked
  }
  const menuChange = (key: "status" | "fee") => (values: string[]) => setPick(key, values.length === 0 ? null : pickFrom(values, wholes[key]))

  const valueWords = (key: ValueKey) => {
    const pick = state[key]
    return pick && `${VALUE_COLUMNS[key].label}: ${pickWords(pick, lists[key], VALUE_COLUMNS[key].noun)}`
  }
  const on = [state.applied && `Applied ${formatDate(state.applied)}`, valueWords("name"), valueWords("class"), valueWords("status"), valueWords("fee")].filter(Boolean) as string[]
  const clearFilters = () => set({ applied: "", name: null, class: null, status: null, fee: null })

  const sortOf = (key: SortKey) => (state.sort?.key === key ? state.sort.dir : null)
  const ariaSort = (key: SortKey) => {
    const dir = sortOf(key) ?? (state.sort === null && key === "applied" ? "desc" : null)
    return dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined
  }
  const header = (label: string, key: SortKey, filter: { on: boolean; wide?: boolean; draw: (close: () => void) => ReactNode }, sortWords: typeof NAME_SORT_WORDS) => (
    <ColumnHeader
      label={label}
      sort={sortOf(key)}
      onSort={() => set({ sort: nextSort(state.sort, key) })}
      filter={filter.draw}
      filterOn={filter.on}
      filterWide={filter.wide}
      sortWords={sortWords}
    />
  )
  const valueHeader = (key: ValueKey, sortWords: typeof NAME_SORT_WORDS) =>
    header(VALUE_COLUMNS[key].label, key, { on: state[key] !== null, draw: (close) => valuePanel(key, close) }, sortWords)

  // Fixed widths, so the headings never move; Student takes the rest (prototype v8).
  const columns: TableColumn<StudentRow>[] = [
    {
      name: "Applied",
      width: 118,
      header: header(
        "Applied",
        "applied",
        {
          on: state.applied !== "",
          wide: true,
          draw: (close) => (
            <DatePanel
              value={state.applied}
              today={today}
              onPick={(day) => {
                set({ applied: day })
                close()
              }}
            />
          ),
        },
        DATE_SORT_WORDS,
      ),
      ariaSort: ariaSort("applied"),
      cell: (row) => <span className="ag-nowrap">{formatDate(row.appliedOn)}</span>,
    },
    {
      // The name, and the Admission Number under it; the whole row opens the sheet.
      name: "Student",
      header: valueHeader("name", NAME_SORT_WORDS),
      ariaSort: ariaSort("name"),
      rowHeader: true,
      cell: (row) => (
        <span className="iv-student">
          <span className="iv-student-top">
            <span className="iv-name" data-closed={row.closed ? "" : undefined}>
              <Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />
            </span>
          </span>
          <span className="iv-adm">
            <Highlight text={row.admissionNumber} marks={admissionMarks(row.admissionNumber, terms)} />
          </span>
        </span>
      ),
    },
    { name: "Class", width: 120, header: valueHeader("class", CLASS_SORT_WORDS), ariaSort: ariaSort("class"), cell: (row) => row.className },
    { name: "Status", width: 140, header: valueHeader("status", NAME_SORT_WORDS), ariaSort: ariaSort("status"), cell: (row) => <StatusChip status={row.status} /> },
    {
      name: "Interview fee",
      width: 220,
      header: valueHeader("fee", NAME_SORT_WORDS),
      ariaSort: ariaSort("fee"),
      cell: (row) =>
        row.feePaid ? (
          <span className="ag-nowrap">
            Paid{row.amountOff > 0 && <span className="iv-quiet"> · {tzs(row.amountOff)} off</span>}
          </span>
        ) : (
          <span className="iv-quiet">Not paid</span>
        ),
    },
  ]

  const hiddenLine = hidden > 0 && <p className="ag-rec-hidden">{hidden} more in a school you can’t see.</p>

  if (!anyStudents) {
    return (
      <div className="iv-stack">
        <Card role="status">
          <EmptyState illustration="inbox" title="No students referred yet." />
        </Card>
        {hiddenLine}
      </div>
    )
  }

  const search = state.q.trim()
  const matching = narrowed(state)
  const openRow = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null

  return (
    <div className="iv-stack">
      <StickyTools>
        <div className="iv-toolbar">
          <SearchField
            value={state.q}
            onChange={(q) => set({ q })}
            label="Search students by name or Admission Number"
            placeholder="Search a name or Admission Number"
            className="iv-search"
          />
          <Select
            aria-label="Enrollment year"
            prefix="Enrollment year"
            className="iv-year"
            value={String(year)}
            options={years.map((each) => ({ value: String(each.year), label: String(each.year), hint: `· ${each.count} ${each.count === 1 ? "student" : "students"}` }))}
            // Replaced, as the table's own state is: Back goes to the page before the record.
            onValueChange={(value) => router.replace(agentRecordHref(agentId, Number(value)))}
          />
          <FilterGroupsMenu
            title="Filter students by"
            onClear={() => set({ status: null, fee: null })}
            groups={[
              { key: "status", label: "Status", hint: MANY_HINT, many: true, look: "grid", options: STATUS_CHOICES, value: menuValue("status"), onChange: menuChange("status") },
              { key: "fee", label: "Interview fee", many: true, look: "grid", options: FEE_CHOICES, value: menuValue("fee"), onChange: menuChange("fee") },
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

      <Card role={shown.length === 0 ? "status" : undefined}>
        <Table
          label={`Students for ${year}`}
          columns={columns}
          rows={pageRows}
          rowKey={(row) => row.id}
          onOpen={(row) => set({ open: row.id })}
          rowLabel={(row) => `${row.studentName}, ${row.admissionNumber}: open the student`}
          sticky
          compact
          minWidth={720}
          empty={
            rows.length === 0 ? (
              <EmptyState illustration="inbox" title={`No students for ${year} yet.`} />
            ) : (
              <EmptyState
                illustration="search"
                title={search ? `No student matches “${search}”${on.length ? " with these filters." : "."}` : "No students match these filters."}
                action={
                  <span className="iv-acts">
                    {search && <TextLink onClick={() => set({ q: "" })}>Clear the search</TextLink>}
                    {on.length > 0 && <TextLink onClick={clearFilters}>Clear filters</TextLink>}
                  </span>
                }
              />
            )
          }
        />
      </Card>
      {shown.length > 0 && (
        <ListFoot
          summary={
            <>
              Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{shown.length}</b>{" "}
              {matching ? `matching ${shown.length === 1 ? "student" : "students"}` : shown.length === 1 ? "student" : "students"}
            </>
          }
          pagination={{
            label: "Student pages",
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
      {hiddenLine}

      <StudentSheet
        student={openRow}
        year={year}
        onOpenChange={(next) => {
          if (!next) set({ open: null })
        }}
      />
    </div>
  )
}

/** A student's short sheet (prototype v8): who they are, their custodian, the interview fee, and Open full record. */
function StudentSheet({ student, year, onOpenChange }: { student: StudentRow | null; year: number; onOpenChange: (open: boolean) => void }) {
  // The sheet keeps the last student while it slides out.
  const [last, setLast] = useState(student)
  if (student && student !== last) setLast(student)
  const row = student ?? last
  if (!row) return null
  return (
    <Sheet
      open={student !== null}
      onOpenChange={onOpenChange}
      placement="side"
      title={row.studentName}
      chips={<StatusChip status={row.status} />}
      closeLabel="Close"
      foot={
        <ButtonLink href={`/staff/applicants/${row.id}`} size="wide">
          Open full record
        </ButtonLink>
      }
    >
      <Section title="Student">
        <KeyValueList
          items={[
            { key: "Admission Number", value: row.admissionNumber },
            { key: "Class", value: row.className },
            { key: "Enrollment year", value: String(year) },
            { key: "Applied", value: WHEN.format(new Date(row.createdAt)) },
          ]}
        />
      </Section>
      <Section title="Custodian">
        {row.custodian ? (
          <KeyValueList
            items={[
              { key: "Name", value: row.custodian.name, reason: row.custodian.relationship ?? undefined },
              {
                key: "Mobile",
                value: (
                  <a href={`tel:${row.custodian.phone}`} className="ag-tel">
                    {displayPhone(row.custodian.phone)}
                  </a>
                ),
              },
            ]}
          />
        ) : (
          <p className="ag-p ag-quiet">None on record.</p>
        )}
      </Section>
      <Section title="Interview fee">
        <p className="ag-p">{row.feePaid ? (row.amountOff > 0 ? `Paid. The code took ${tzs(row.amountOff)} off.` : "Paid.") : "Not paid yet."}</p>
      </Section>
    </Sheet>
  )
}
