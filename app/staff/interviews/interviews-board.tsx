"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useMemo, type ReactNode } from "react"

import {
  ChangeView,
  EmptyState,
  type FilterGroup,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  ListFoot,
  NameCell,
  PageHeader,
  ResultTag,
  RowsChip,
  type RowsPerPage,
  SearchField,
  Select,
  StandardTable,
  type StandardColumn,
  TableStage,
  Tag,
  TextLink,
  ToolsRow,
  useRememberedRows,
  useRememberedView,
  writeListAddress,
} from "@/components/kit"
import { pickWords } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import { chipsTwoAcross, filterOn, hideColumn, isDefaultView, shownColumns, textOf, withFilter, type CellValue, type TableFilter } from "@/lib/table-board"

import {
  admissionMarks,
  INTERVIEW_COLUMNS,
  interviewsHref,
  nameMarks,
  nextSort,
  pageCount,
  pageKeeping,
  pageOf,
  parseBoard,
  passes,
  searchTerms,
  sortRows,
  type BoardRow,
  type BoardState,
  type ColumnKey,
} from "./board"
import { InterviewSheet } from "./interview-sheet"
import { recordFromInterviews } from "./record-link"
import { useSendMany } from "./send-many"

// What the Student column's sort button says the next press does.
const NAME_SORT_WORDS = {
  lowest: "A to Z",
  highest: "Z to A",
  usual: "back to the newest first",
}

const quiet = (words: string) => <span className="kit-st-none">{words}</span>
const day = (value: CellValue) => <span className="kit-nowrap">{formatDate(String(value))}</span>
const rowLabel = (row: BoardRow) => `${row.studentName}, ${row.admissionNumber}, S/N ${row.serialNumber}: open the interview`
const rowKey = (row: BoardRow) => row.id

// Each column's look, beside its rules in board.ts. Widths from prototype v10.
type Look = Omit<StandardColumn<BoardRow>, keyof (typeof INTERVIEW_COLUMNS)[number]> & {
  // What "Filtered by" calls a pick of more than one, such as "3 students".
  noun?: string
  noneOption?: string
}

/** The Interviews columns as the table draws them. */
function tableColumns({
  terms,
  today,
  count,
  sentCell,
}: {
  terms: readonly string[]
  today: string
  count: number
  sentCell: (row: BoardRow) => ReactNode
}): (StandardColumn<BoardRow> & { key: ColumnKey; noun?: string })[] {
  const looks: Record<ColumnKey, Look> = {
    sn: {
      label: "S/N",
      width: 64,
      noun: "numbers",
      placeholders: ["1", String(Math.max(count, 1))],
      cell: (row) => <span className="kit-strong">{row.serialNumber}</span>,
    },
    registered: {
      label: "Registered",
      width: 124,
      dayBounds: { max: today },
      cell: (_, value) => day(value),
    },
    student: {
      label: "Student",
      width: 236,
      frozen: true,
      noun: "students",
      sortWords: NAME_SORT_WORDS,
      cell: (row) => <NameCell name={<Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />} closed={!!row.closed} />,
    },
    admission: {
      label: "Admission Number",
      width: 156,
      noun: "numbers",
      cell: (row) => (
        <span className="kit-nowrap">
          <Highlight text={row.admissionNumber} marks={admissionMarks(row.admissionNumber, terms)} />
        </span>
      ),
    },
    status: {
      label: "Status",
      width: 168,
      cell: (row) => (row.closed ? <Tag tone={row.closed.declined ? "bad" : "line"}>{row.closed.text}</Tag> : quiet("Open")),
    },
    gender: {
      label: "Gender",
      width: 104,
      noneOption: "Not given",
      noneLast: true,
      noneLabel: "Not given",
    },
    class: {
      label: "Class",
      width: 100,
      cell: (row) => <span className="kit-nowrap">{row.className}</span>,
    },
    boarding: { label: "Day or boarding", width: 136 },
    interviewed: {
      label: "Interviewed",
      width: 124,
      noneLabel: "Not yet",
      dayBounds: { max: today },
      cell: (_, value) => (value ? day(value) : quiet("Not yet")),
    },
    result: {
      label: "Result",
      width: 124,
      noneOption: "No result yet",
      cell: (row) => (row.result === null ? <span className="kit-st-none kit-nowrap">No result yet</span> : <ResultTag result={row.result} />),
    },
    score: {
      label: "Score",
      width: 84,
      align: "end",
      noun: "scores",
      filterHint: "In %.",
      placeholders: ["0", "100"],
      cell: (row) => (row.score === null ? quiet("–") : `${row.score}%`),
    },
    fee: {
      label: "Interview fee",
      width: 128,
      cell: (row) => <Tag tone={row.feeStatus === "Paid" ? "ok" : "wait"}>{row.feeStatus}</Tag>,
    },
    sent: {
      label: "Result sent",
      width: 124,
      cell: (row) => sentCell(row) ?? (row.sentOn ? day(row.sentOn) : quiet("Not sent")),
    },
  }
  return INTERVIEW_COLUMNS.map((column) => ({
    ...column,
    ...looks[column.key],
  }))
}

/** How "Filtered by" says a column's filter. */
function filterWords(column: StandardColumn<BoardRow> & { noun?: string }, filter: TableFilter, listed: readonly string[]): string {
  const show = (value: string) => (column.type === "date" ? formatDate(value) : column.key === "score" ? `${value}%` : value)
  if ("pick" in filter)
    return `${column.label}: ${pickWords(filter.pick, listed, column.noun ?? "values", (value) => (value === "" ? (column.noneOption ?? "none") : show(value)))}`
  if ("range" in filter) {
    const { from, to } = filter.range
    const range = from && to ? (from === to ? show(from) : `${show(from)} to ${show(to)}`) : from ? `from ${show(from)}` : `up to ${show(to)}`
    return `${column.label} ${range}`
  }
  if (column.key === "sent") return `Result ${filter.options.map((option) => option.toLowerCase()).join(", ")}`
  return filter.options.map((option) => (option === "" ? (column.noneOption ?? "None") : option)).join(", ")
}

/**
 * The Interviews list on the standard table (spec #794, prototype v10): the
 * whole enrollment year, searched, filtered, sorted and paged here as staff
 * type. Each column sorts and filters by its type from its heading; Change
 * view picks the columns, kept on this computer. The state is the address,
 * written with replaceState, so nothing goes back to the server until the
 * year changes or a save refreshes the rows. Read-only: edit mode comes with
 * #799.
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
  savedView,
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
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
}) {
  const router = useRouter()
  const params = useSearchParams()
  // The cookie as the browser holds it now, so a list Back brings from the router's cache (with an older savedRows)
  // still shows what was picked last; the server's value only for the first paint.
  const [rowsHere, rememberRows] = useRememberedRows(savedRows)
  const [hidden, rememberView] = useRememberedView("interviews", INTERVIEW_COLUMNS, savedView)
  const state = parseBoard(params, rowsHere)
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  const many = useSendMany(rows)

  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const set = (changes: Partial<BoardState>) => writeListAddress(state, changes, (next) => interviewsHref(year, next, null))

  const columns = useMemo(
    () =>
      tableColumns({
        terms,
        today,
        count: rows.length,
        sentCell: many.sentCell,
      }),
    [terms, today, rows.length, many.sentCell],
  )
  const address = { filters: state.filters, sort: state.sort }
  const onShow = shownColumns(INTERVIEW_COLUMNS, hidden, address)
  // Change view ticks what is on screen, a column the address shows for this visit included; Default view is on while that or the saved view differs from the defaults.
  const offShow = new Set(INTERVIEW_COLUMNS.filter((column) => !onShow.includes(column.key)).map((column) => column.key))
  const drawn = columns.filter((column) => onShow.includes(column.key))

  const shown = useMemo(
    () =>
      sortRows(
        rows.filter((row) => passes(row, state, terms)),
        state.sort,
      ),
    [rows, state, terms],
  )
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)

  // A new rows per page keeps the first row on screen in view, and this computer remembers it.
  const setRows = (next: RowsPerPage) => {
    rememberRows(next, () => set({ rows: next, page: pageKeeping(from, next) }))
  }
  const setFilter = (key: string, filter: TableFilter | null) => set({ filters: withFilter(state.filters, key, filter) })
  const columnOf = (key: string) => columns.find((column) => column.key === key)!
  // A text column's list: the values of the rows the other filters leave; and every value in the year, for the pick.
  const listValues = (key: string) => [...new Set(rows.filter((row) => passes(row, state, terms, key)).map((row) => textOf(columnOf(key).value(row))))]
  const columnValues = (key: string) => [...new Set(rows.map((row) => textOf(columnOf(key).value(row))))]

  // Hiding a column takes its filter and sort with it; a column the address alone shows hides the same way.
  const hideAll = (keys: readonly string[]) => {
    const next = keys.reduce((now, key) => hideColumn(now, key), address)
    // A filter or sort taken away changes the list, so it starts again at page 1.
    if (next.filters !== state.filters || next.sort !== state.sort) set({ filters: next.filters, sort: next.sort, page: 1 })
  }
  const toggleColumn = (key: string, show: boolean) => {
    const next = new Set(hidden)
    if (show) next.delete(key)
    else next.add(key)
    rememberView(next)
    if (!show) hideAll([key])
  }
  const defaultView = () => {
    const next = new Set(INTERVIEW_COLUMNS.filter((column) => column.hidden).map((column) => column.key))
    rememberView(next)
    hideAll([...next])
  }

  // The Filter menu gathers the chips of every class and choice column on show.
  const chipColumns = drawn.filter((column) => column.type === "class" || column.type === "choice")
  const groups = chipColumns.map((column): FilterGroup => {
    const filter = state.filters[column.key]
    const none = column.noneOption ? [{ value: "", label: column.noneOption }] : []
    const options = (column.options ?? []).map((option) => ({
      value: option,
      label: option,
    }))
    const all = column.noneLast ? [...options, ...none] : [...none, ...options]
    return {
      key: column.key,
      label: column.label,
      hint: column.type === "class" ? "You can select multiple classes." : "You can select more than one.",
      many: true,
      look: "grid",
      noAll: true,
      half: chipsTwoAcross(column.type, all.map((option) => option.label)),
      options: all,
      value: filter && "options" in filter ? filter.options : [],
      onChange: (next: string[]) => setFilter(column.key, next.length ? { options: next } : null),
    }
  })
  const clearMenu = () => {
    let filters = state.filters
    for (const column of chipColumns) filters = withFilter(filters, column.key, null)
    set({ filters })
  }
  const clearFilters = () => set({ filters: {} })

  const on = drawn
    .filter((column) => filterOn(state.filters[column.key]))
    .map((column) => filterWords(column, state.filters[column.key], listValues(column.key)))

  const open = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null
  const matching = state.q.trim() !== "" || on.length > 0
  const search = state.q.trim()

  return (
    <>
      <PageHeader title="Interviews" count={rows.length} countLabel={`${rows.length} ${rows.length === 1 ? "interview" : "interviews"} for ${year}`} />
      <TableStage>
        <ToolsRow>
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
            onValueChange={(value) => router.push(interviewsHref(Number(value)))}
          />
          <ChangeView
            columns={columns.map((column) => ({
              key: column.key,
              label: column.label,
              always: column.always,
            }))}
            hidden={offShow}
            isDefault={isDefaultView(offShow, INTERVIEW_COLUMNS) && isDefaultView(hidden, INTERVIEW_COLUMNS)}
            onToggle={toggleColumn}
            onReset={defaultView}
          />
          <FilterGroupsMenu title="Filter interviews by" groups={groups} onClear={clearMenu} clearLabel="Clear these filters" />
        </ToolsRow>

        {on.length > 0 && <FilterLine filters={on} onClear={clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {matching ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : ""}
        </p>

        {canSend && many.bar}

        <StandardTable
          page={page}
          label={`Interviews for ${year}`}
          columns={drawn}
          rows={pageRows}
          rowKey={rowKey}
          filters={state.filters}
          onFilter={setFilter}
          sort={state.sort}
          onSort={(key) => set({ sort: nextSort(state.sort, key) })}
          listValues={listValues}
          columnValues={columnValues}
          onOpen={(row) => set({ open: row.id })}
          rowLabel={rowLabel}
          openKey={state.open}
          pick={canSend ? many.pick : undefined}
          words={{ formatDay: formatDate }}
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
              clear={
                rows.length > 0
                  ? [
                      search && (
                        <TextLink key="search" onClick={() => set({ q: "" })}>
                          Clear the search
                        </TextLink>
                      ),
                      on.length > 0 && (
                        <TextLink key="filters" onClick={clearFilters}>
                          Clear filters
                        </TextLink>
                      ),
                    ]
                  : undefined
              }
            />
          }
          foot={
            shown.length > 0 && (
              <ListFoot
                summary={
                  <>
                    Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{shown.length}</b>{" "}
                    {matching ? `matching ${shown.length === 1 ? "interview" : "interviews"}` : shown.length === 1 ? "interview" : "interviews"}
                  </>
                }
                pagination={{
                  label: "Interview pages",
                  page,
                  pageCount: pageCount(shown.length, state.rows),
                  onPage: (each) => set({ page: each }),
                  previousLabel: "Previous page",
                  nextLabel: "Next page",
                  pageLabel: (each) => `Page ${each}`,
                }}
              />
            )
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
