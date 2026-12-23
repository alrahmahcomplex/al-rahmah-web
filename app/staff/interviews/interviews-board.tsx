"use client"

import dynamic from "next/dynamic"
import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import {
  askBeforeLeaving,
  type CellGetter,
  ChangeView,
  createDraftStore,
  type DraftStore,
  EditTableButton,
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
  type TableEditing,
  TableStage,
  Tag,
  TextLink,
  ToolsRow,
  useRememberedRows,
  useRememberedView,
  useWideScreen,
  writeListAddress,
} from "@/components/kit"
import { pickWords } from "@/lib/list-board"
import { schoolOfClass } from "@/lib/school-of-class"
import { formatDate } from "@/lib/school-calendar"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import {
  defaultView,
  filterChipsTwoAcross,
  filterOn,
  hideColumn,
  inViewOrder,
  isDefaultView,
  moveColumn,
  shownColumns,
  takesOneValue,
  textOf,
  withFilter,
  type CellValue,
  type TableFilter,
  type TableView,
} from "@/lib/table-board"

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
import type { EditModeProps, Refused } from "./edit-mode"
import { InterviewSheet } from "./interview-sheet"
import { recordFromInterviews } from "./record-link"
import { afterEdit, blockedWhy, checkCell, CELL_FIELDS, interviewedBounds } from "./rules"
import { useSendMany } from "./send-many"

// Edit mode's own code loads when the pencil is first pressed, or when changes wait from before a reload.
const EditMode = dynamic<EditModeProps>(() => import("./edit-mode"), { ssr: false })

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

// The drafted rows' ids, as one string, so the board draws again only when a row gains or loses its first change.
function useDraftedIds(store: { subscribe: (listener: () => void) => () => void; get: () => Readonly<Record<string, unknown>> }): string {
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store])
  return useSyncExternalStore(
    subscribe,
    () => Object.keys(store.get()).join(","),
    () => "",
  )
}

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
}): (StandardColumn<BoardRow> & { key: ColumnKey; noun?: string })[] {
  // A class change goes only to the classes of the schools the person sees, as on the record (ADR 0011).
  const seenClasses = LEAD_CLASSES.filter((className) => sees.includes(schoolOfClass(className)))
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
      words: dayWords(""),
      cell: (_, value) => day(value),
    },
    student: {
      label: "Student",
      width: 236,
      frozen: true,
      noun: "students",
      sortWords: NAME_SORT_WORDS,
      cell: (row) => <NameCell name={<Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />} closed={!!row.closed} />,
      // The name saves from its own sheet, at once, never as a draft.
      editor: openName,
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
      cell: (_, value) => <span className="kit-nowrap">{String(value)}</span>,
      editOptions: () => seenClasses,
    },
    boarding: { label: "Day or boarding", width: 136 },
    interviewed: {
      label: "Interviewed",
      width: 124,
      noneLabel: "Not yet",
      dayBounds: { max: today },
      words: dayWords("Not yet"),
      cell: (_, value) => (value ? day(value) : quiet("Not yet")),
      editBounds: (row) => interviewedBounds(row, today),
    },
    result: {
      label: "Result",
      width: 124,
      noneOption: "No result yet",
      noneLabel: "No result yet",
      cell: (_, value) => (value === null ? <span className="kit-st-none kit-nowrap">No result yet</span> : <ResultTag result={value as NonNullable<BoardRow["result"]>} />),
    },
    score: {
      label: "Score",
      width: 84,
      align: "end",
      noun: "scores",
      placeholders: ["0", "100"],
      words: (_, value) => (value === null || value === "" ? "–" : `${value}%`),
      cell: (_, value) => (value === null || value === "" ? quiet("–") : `${value}%`),
    },
    fee: {
      label: "Interview fee",
      width: 128,
      cell: (_, value) => <Tag tone={value === "Paid" ? "ok" : "wait"}>{String(value)}</Tag>,
    },
    sent: {
      label: "Result sent",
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

/** The columns on show in the person's order, the same array until one of them changes, so the rows needn't draw again. */
function useDrawnColumns<Column extends { key: string }>(columns: readonly Column[], order: readonly string[], onShow: string): Column[] {
  return useMemo(() => {
    const keys = onShow.split(",")
    return inViewOrder(columns, order).filter((column) => keys.includes(column.key))
  }, [columns, order, onShow])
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
 * (edit-mode.tsx). The rules are the page's own (rules.ts).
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
  rows: BoardRow[]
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
  const params = useSearchParams()
  // The cookie as the browser holds it now, so a list Back brings from the router's cache (with an older savedRows)
  // still shows what was picked last; the server's value only for the first paint.
  const [rowsHere, rememberRows] = useRememberedRows(savedRows)
  const [view, rememberView] = useRememberedView("interviews", INTERVIEW_COLUMNS, savedView)
  const state = parseBoard(params, rowsHere)
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  const many = useSendMany(rows)

  // ---------- edit mode ----------
  const wide = useWideScreen()
  const canEditAny = rights.details || rights.results || rights.fee
  // One year's changes, kept in this tab until saved or discarded.
  const store = useMemo(() => createDraftStore({ storageKey: `drafts:interviews:${year}` }), [year])
  const draftedKey = useDraftedIds(store)
  const drafted = useMemo(() => new Set(draftedKey ? draftedKey.split(",") : []), [draftedKey])
  const [editingOn, setEditingOn] = useState(false)
  const editing = editingOn && wide && canEditAny
  const [refused, setRefused] = useState<Refused>({})
  const refusedText = useMemo(
    () => Object.fromEntries(Object.entries(refused).map(([id, cells]) => [id, Object.fromEntries(Object.entries(cells).map(([key, cell]) => [key, cell.text]))])),
    [refused],
  )
  const [waiting, setWaiting] = useState<(() => void) | null>(null)
  const [nameRow, setNameRow] = useState<BoardRow | null>(null)
  const openName = useCallback((row: BoardRow) => setNameRow(row), [])
  const closeName = useCallback(() => setNameRow(null), [])

  // Changes kept from before a reload come back with edit mode on. A change to a row no longer
  // on the list, or to a column the person may no longer change, is let go.
  const [restored, setRestored] = useState<DraftStore | null>(null)
  useEffect(() => {
    if (restored === store || !wide) return
    /* eslint-disable react-hooks/set-state-in-effect -- reading the tab's storage after hydration */
    setRestored(store)
    const kept = store.get()
    for (const [id, cells] of Object.entries(kept)) {
      if (!rows.some((row) => row.id === id)) store.drop(id)
      else for (const key of Object.keys(cells)) if (!CELL_FIELDS[key as ColumnKey] || !mayEdit(key as ColumnKey, rights)) store.drop(id, key)
    }
    if (store.count() > 0 && canEditAny) setEditingOn(true)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [restored, wide, store, rows, rights, canEditAny])

  // A row that leaves the list as it is read again (moved to a school out of sight, or deleted) takes its changes with it.
  useEffect(() => {
    for (const id of Object.keys(store.get())) if (!rows.some((row) => row.id === id)) store.drop(id)
  }, [store, rows])

  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const set = (changes: Partial<BoardState>) => writeListAddress(state, changes, (next) => interviewsHref(year, next, null))

  const setEditing = (on: boolean) => {
    if (on) {
      // Results go only from saved values: the ticks clear, and the sheet closes.
      many.clear()
      if (state.open) set({ open: null })
      setEditingOn(true)
    } else if (store.count() > 0) setWaiting(() => () => setEditingOn(false))
    else {
      setRefused({})
      setEditingOn(false)
    }
  }

  const columns = useMemo(
    () =>
      tableColumns({
        terms,
        today,
        count: rows.length,
        sentCell: many.sentCell,
        rights,
        sees,
        openName,
      }),
    [terms, today, rows.length, many.sentCell, rights, sees, openName],
  )
  const address = { filters: state.filters, sort: state.sort }
  const onShow = shownColumns(INTERVIEW_COLUMNS, view.hidden, address)
  // Change view ticks what is on screen, a column the address shows for this visit included; Default view is on while that or the saved view differs from the defaults.
  const offShow = new Set(INTERVIEW_COLUMNS.filter((column) => !onShow.includes(column.key)).map((column) => column.key))
  const drawn = useDrawnColumns(columns, view.order, onShow.join(","))

  const edit: TableEditing<BoardRow> = {
    store,
    check: (row, key, get) => checkCell(row, key, get, today),
    afterEdit: (row, key, to, get) => afterEdit(row, key, to, get, today),
    refused: refusedText,
    // Changing a refused cell again sends it again, with the interview cells refused only because it was; a cell refused on its own waits until it is changed too.
    onEdit: (id, key) => {
      const cells = refused[id]
      if (!cells) return
      const partners = RESULT_KEYS.includes(key as ColumnKey) ? RESULT_KEYS.filter((each) => each !== key && cells[each]?.partner) : []
      const clear = [key, ...partners].filter((each) => each in cells)
      if (clear.length === 0) return
      // A partner the colleague saved with the same value has nothing left to send.
      const row = rows.find((each) => each.id === id)
      const drafted = store.row(id)
      for (const each of partners) {
        const column = columns.find((one) => one.key === each)
        if (row && column && drafted?.[each] && drafted[each].to === column.value(row)) store.drop(id, each)
      }
      setRefused((now) => {
        if (!now[id]) return now
        const next = { ...now[id] }
        for (const each of clear) delete next[each]
        return { ...now, [id]: next }
      })
    },
    columns,
  }

  // Filtering and sorting use the saved values; a row with changes stays in the list whatever the filters say.
  const shown = useMemo(
    () =>
      sortRows(
        rows.filter((row) => drafted.has(row.id) || passes(row, state, terms)),
        state.sort,
      ),
    [rows, state, terms, drafted],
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
  // How many rows a choice would leave, the other filters and the search kept.
  const optionCount = (key: string, option: string) => rows.filter((row) => passes(row, state, terms, key) && textOf(columnOf(key).value(row)) === option).length

  // Hiding a column takes its filter and sort with it; a column the address alone shows hides the same way.
  const hideAll = (keys: readonly string[]) => {
    const next = keys.reduce((now, key) => hideColumn(now, key), address)
    // A filter or sort taken away changes the list, so it starts again at page 1.
    if (next.filters !== state.filters || next.sort !== state.sort) set({ filters: next.filters, sort: next.sort, page: 1 })
  }
  const setView = (changes: Partial<TableView>) => rememberView({ ...view, ...changes })
  const toggleColumn = (key: string, show: boolean) => {
    const next = new Set(view.hidden)
    if (show) next.delete(key)
    else next.add(key)
    setView({ hidden: next })
    if (!show) hideAll([key])
  }
  const toggleAll = (show: boolean) => {
    const keys = show ? [] : INTERVIEW_COLUMNS.filter((column) => !column.always).map((column) => column.key)
    setView({ hidden: new Set(keys) })
    hideAll(keys)
  }
  // The columns shown, their order, their widths and the rows' height, all as they started.
  const resetView = () => {
    const next = defaultView(INTERVIEW_COLUMNS)
    rememberView(next)
    hideAll([...next.hidden])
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
    const one = takesOneValue(column)
    return {
      key: column.key,
      label: column.label,
      hint: one ? undefined : column.type === "class" ? "You can select multiple classes." : "You can select more than one.",
      many: true,
      one,
      look: "grid",
      half: filterChipsTwoAcross(column.type, all.length),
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
          <ChangeView
            columns={columns.map((column) => ({
              key: column.key,
              label: column.label,
              always: column.always,
            }))}
            hidden={offShow}
            isDefault={isDefaultView({ ...view, hidden: offShow }, INTERVIEW_COLUMNS) && isDefaultView(view, INTERVIEW_COLUMNS)}
            onToggle={toggleColumn}
            onToggleAll={toggleAll}
            onReset={resetView}
          />
          <FilterGroupsMenu title="Filter interviews by" groups={groups} onClear={clearMenu} clearLabel="Clear these filters" />
          {canEditAny && wide && <EditTableButton on={editing} onChange={setEditing} disabled={many.busy && !editing} />}
        </ToolsRow>

        {(editing || drafted.size > 0 || nameRow) && (
          <EditMode
            store={store}
            rows={rows}
            columns={columns}
            edit={edit}
            editing={editing}
            refused={refused}
            setRefused={setRefused}
            waiting={waiting}
            onWaitingDone={() => setWaiting(null)}
            nameRow={nameRow}
            onNameClose={closeName}
          />
        )}

        {on.length > 0 && <FilterLine filters={on} onClear={clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {matching ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : ""}
        </p>

        {canSend && !editing && many.bar}

        <StandardTable
          page={page}
          label={`Interviews for ${year}`}
          columns={drawn}
          rows={pageRows}
          allRows={rows}
          rowKey={rowKey}
          filters={state.filters}
          onFilter={setFilter}
          sort={state.sort}
          onSort={(key) => set({ sort: nextSort(state.sort, key) })}
          listValues={listValues}
          columnValues={columnValues}
          optionCount={optionCount}
          today={today}
          onOpen={(row) => set({ open: row.id })}
          editing={editing}
          edit={edit}
          arrange={{
            widths: view.widths,
            rowHeight: view.rowHeight,
            onWidth: (key, width) => {
              const next = { ...view.widths }
              if (width === null) delete next[key]
              else next[key] = width
              setView({ widths: next })
            },
            onMove: (key, before) => setView({ order: moveColumn(view.order, key, before) }),
            onRowHeight: (rowHeight) => setView({ rowHeight }),
          }}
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
