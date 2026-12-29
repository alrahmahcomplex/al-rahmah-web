"use client"

import { useSearchParams } from "next/navigation"
import { useMemo } from "react"

import {
  ChangeView,
  EmptyState,
  type FilterGroup,
  FilterGroupsMenu,
  FilterLine,
  ListFoot,
  LoadingState,
  Note,
  PageHeader,
  RowsChip,
  type RowsPerPage,
  SearchField,
  StandardTable,
  type StandardColumn,
  TableStage,
  TextLink,
  ToolsRow,
  useRememberedRows,
  useRememberedView,
  writeListAddress,
} from "@/components/kit"
import { nextSort, pageCount, pageKeeping, pageOf, pickWords } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import { AUDIT_AREAS } from "@/lib/services/system-audit"
import {
  defaultView,
  filterChipsTwoAcross,
  filterOn,
  hideColumn,
  inViewOrder,
  isDefaultView,
  moveColumn,
  readRange,
  shownColumns,
  textOf,
  withFilter,
  type TableFilter,
  type TableView,
} from "@/lib/table-board"

import { AuditSheet } from "./audit-sheet"
import { AUDIT_COLUMNS, auditHref, auditTerms, auditWindow, parseAuditBoard, passes, sortRows, type AuditBoardRow, type AuditBoardState, type AuditColumnKey } from "./board"
import { useAuditRows, type FirstChunk } from "./use-audit-rows"

const PAYMENTS = AUDIT_AREAS.find((area) => area.value === "payment")!.label

const LABELS: Record<AuditColumnKey, string> = {
  date: "Date",
  event: "Event",
  actor: "Actor",
  area: "Area",
  record: "Record",
  admission: "Admission Number",
}
// What "Filtered by" calls a pick of more than one, such as "3 people".
const NOUNS: Partial<Record<AuditColumnKey, string>> = { event: "events", actor: "people", record: "records", admission: "numbers" }

const AZ = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const rowKey = (row: AuditBoardRow) => String(row.id)
const rowLabel = (row: AuditBoardRow) => `${row.event}, ${row.record}, by ${row.actor}, ${row.when}. Open the details.`
const nowrap = (text: string) => <span className="kit-nowrap">{text}</span>
const entries = (count: number) => (count === 1 ? "entry" : "entries")

type Column = StandardColumn<AuditBoardRow> & { key: AuditColumnKey }

/** The Audit columns as the table draws them. Their rules are in board.ts. */
function tableColumns(today: string, sees: { payments: boolean }): Column[] {
  const looks: Record<AuditColumnKey, Omit<Column, "key" | "type" | "value" | "label">> = {
    date: {
      width: 156,
      sortWords: { lowest: "oldest first", highest: "newest first", usual: "back to the newest first" },
      dayBounds: { max: today },
      words: (row) => row.when,
      cell: (row) => (
        <time dateTime={row.at} className="kit-meta kit-nowrap">
          {row.when}
        </time>
      ),
    },
    event: { width: 260, frozen: true, sortWords: AZ },
    actor: { width: 190, sortWords: AZ, cell: (row) => nowrap(row.actor) },
    area: { width: 170, options: AUDIT_AREAS.map((area) => area.label).filter((area) => sees.payments || area !== PAYMENTS) },
    record: { width: 220, sortWords: AZ, cell: (row) => nowrap(row.record) },
    admission: {
      width: 156,
      sortWords: AZ,
      noneLabel: "–",
      cell: (row) => (row.admissionNumber ? nowrap(row.admissionNumber) : <span className="kit-st-none">–</span>),
    },
  }
  return AUDIT_COLUMNS.map((column) => ({ ...column, ...looks[column.key], label: LABELS[column.key] }))
}

/** How "Filtered by" says a column's filter. `listed` is the values its tick-box list shows. */
function filterWords(key: AuditColumnKey, filter: TableFilter, listed: readonly string[]): string {
  if ("pick" in filter) return `${LABELS[key]}: ${pickWords(filter.pick, listed, NOUNS[key] ?? "values", (value) => (value === "" ? "none" : value))}`
  if ("options" in filter) return filter.options.join(", ")
  const { from, to } = readRange(filter.range) ?? filter.range
  const days = from && to ? (from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`) : from ? `from ${formatDate(from)}` : `up to ${formatDate(to)}`
  return `${LABELS[key]} ${days}`
}

/**
 * The Audit list on the standard table (prototype XkxZ3XzbnXgR7FZoPeYtW5 v2):
 * searched, filtered, sorted and paged here as someone types, over the last
 * 90 days, or the days or the record they ask for. The state is the address.
 * The rows are only those audit_entries gives this person.
 */
export function AuditBoard({
  first,
  today,
  seesPayments,
  savedRows,
  savedView,
}: {
  first: FirstChunk
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  // Whether the person sees payments, so the Area filter offers them.
  seesPayments: boolean
  // Rows per page this computer last picked, for an address that doesn't say.
  savedRows: RowsPerPage
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
}) {
  const params = useSearchParams()
  const [rowsHere, rememberRows] = useRememberedRows(savedRows)
  const [view, rememberView] = useRememberedView("audit", AUDIT_COLUMNS, savedView)
  const state = useMemo(() => parseAuditBoard(params, rowsHere), [params, rowsHere])
  const terms = useMemo(() => auditTerms(state.q), [state.q])
  const { rows, total, loading, failed } = useAuditRows(auditWindow(state, today), first)

  const set = (changes: Partial<AuditBoardState>) => writeListAddress(state, changes, auditHref)

  const columns = useMemo(() => tableColumns(today, { payments: seesPayments }), [today, seesPayments])
  const columnOf = (key: string) => columns.find((column) => column.key === key)!
  const address = { filters: state.filters, sort: state.sort }
  const onShow = shownColumns(AUDIT_COLUMNS, view.hidden, address).join(",")
  const drawn = useMemo(() => {
    const keys = onShow.split(",")
    return inViewOrder(columns, view.order).filter((column) => keys.includes(column.key))
  }, [columns, view.order, onShow])
  const offShow = new Set(AUDIT_COLUMNS.filter((column) => !drawn.some((each) => each.key === column.key)).map((column) => column.key))

  const shown = useMemo(
    () =>
      sortRows(
        rows.filter((row) => passes(row, state, terms)),
        state.sort,
      ),
    [rows, state, terms],
  )
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)

  const setRows = (next: RowsPerPage) => rememberRows(next, () => set({ rows: next, page: pageKeeping(from, next) }))
  const setFilter = (key: string, filter: TableFilter | null) => set({ filters: withFilter(state.filters, key, filter) })
  const listValues = (key: string) => [...new Set(rows.filter((row) => passes(row, state, terms, key)).map((row) => textOf(columnOf(key).value(row))))]
  const columnValues = (key: string) => [...new Set(rows.map((row) => textOf(columnOf(key).value(row))))]
  const optionCount = (key: string, option: string) => rows.filter((row) => passes(row, state, terms, key) && textOf(columnOf(key).value(row)) === option).length

  // Hiding a column takes its filter and sort with it; the list then starts again at page 1.
  const hideAll = (keys: readonly string[]) => {
    const next = keys.reduce((now, key) => hideColumn(now, key), address)
    if (next.filters !== state.filters || next.sort !== state.sort) set({ filters: next.filters, sort: next.sort, page: 1 })
  }
  const setView = (changes: Partial<TableView>) => rememberView({ ...view, ...changes })

  // The Filter menu gathers the Area chips while Area is on show.
  const chipColumns = drawn.filter((column) => column.type === "choice")
  const groups = chipColumns.map((column): FilterGroup => {
    const filter = state.filters[column.key]
    const options = (column.options ?? []).map((option) => ({ value: option, label: option }))
    return {
      key: column.key,
      label: column.label,
      hint: "You can select more than one.",
      many: true,
      look: "grid",
      half: filterChipsTwoAcross(
        column.type,
        options.map((option) => option.label),
      ),
      options,
      value: filter && "options" in filter ? filter.options : [],
      onChange: (next: string[]) => setFilter(column.key, next.length ? { options: next } : null),
    }
  })
  const clearFilters = () => set({ filters: {} })

  const on = drawn
    .filter((column) => filterOn(state.filters[column.key]))
    .map((column) => filterWords(column.key, state.filters[column.key], listValues(column.key)))
  const search = state.q.trim()
  const matching = search !== "" || on.length > 0
  // With nothing narrowing it, the list says how many entries there are, the ones still loading included.
  const count = matching ? shown.length : (total ?? shown.length)
  const open = state.open === null ? null : (rows.find((row) => row.id === state.open) ?? null)

  return (
    <>
      <PageHeader title="Audit" count={total ?? undefined} countLabel={total === null ? undefined : `${total} ${entries(total)}`} />
      <TableStage>
        <ToolsRow table>
          <SearchField
            value={state.q}
            onChange={(q) => set({ q })}
            label="Search the audit by name, Admission Number or record id"
            placeholder="Search a name, Admission Number or record id"
          />
          <ChangeView
            columns={columns.map((column) => ({ key: column.key, label: column.label, always: column.always }))}
            hidden={offShow}
            isDefault={isDefaultView({ ...view, hidden: offShow }, AUDIT_COLUMNS) && isDefaultView(view, AUDIT_COLUMNS)}
            onToggle={(key, show) => {
              const hidden = new Set(view.hidden)
              if (show) hidden.delete(key)
              else hidden.add(key)
              setView({ hidden })
              if (!show) hideAll([key])
            }}
            onToggleAll={(show) => {
              const keys = show ? [] : AUDIT_COLUMNS.filter((column) => !column.always).map((column) => column.key)
              setView({ hidden: new Set(keys) })
              hideAll(keys)
            }}
            onReset={() => {
              const next = defaultView(AUDIT_COLUMNS)
              rememberView(next)
              hideAll([...next.hidden])
            }}
          />
          <FilterGroupsMenu
            title="Filter the audit by"
            groups={groups}
            onClear={() => set({ filters: chipColumns.reduce((filters, column) => withFilter(filters, column.key, null), state.filters) })}
            clearLabel="Clear these filters"
          />
        </ToolsRow>

        {on.length > 0 && <FilterLine filters={on} onClear={clearFilters} />}
        {failed && (
          <Note tone="bad" role="alert">
            {rows.length > 0 ? "The older entries could not be loaded. Reload to try again." : "The audit could not be loaded. Reload to try again."}
          </Note>
        )}
        <p className="sr-only" aria-live="polite">
          {matching && !loading ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : ""}
        </p>

        <StandardTable
          page={page}
          label="Audit entries"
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
          openKey={state.open === null ? null : String(state.open)}
          rowLabel={rowLabel}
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
          words={{ formatDay: formatDate }}
          empty={
            // Never "Nothing matches" while entries are still on their way.
            loading ? (
              <LoadingState label="Loading the audit…" />
            ) : failed ? undefined : (
              <EmptyState
                illustration="search"
                title={search ? `Nothing matching “${search}”${on.length ? " with these filters" : ""}.` : "Nothing matches."}
                clear={[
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
                ]}
              />
            )
          }
          foot={
            shown.length > 0 && (
              <ListFoot
                summary={
                  <>
                    Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{count}</b>{" "}
                    {matching ? `matching ${entries(count)}` : entries(count)}
                  </>
                }
                pagination={{
                  label: "Audit pages",
                  page,
                  pageCount: pageCount(shown.length, state.rows),
                  onPage: (each) => set({ page: each }),
                  previousLabel: "Newer",
                  nextLabel: "Older",
                  pageLabel: (each) => `Page ${each}`,
                }}
              />
            )
          }
        />
      </TableStage>

      <AuditSheet row={open} onClose={() => set({ open: null })} />
    </>
  )
}
