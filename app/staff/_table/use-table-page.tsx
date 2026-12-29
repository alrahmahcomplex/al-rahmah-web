"use client"

import { useSearchParams } from "next/navigation"
import { useMemo, type ReactNode } from "react"

import {
  ListFoot,
  RowsChip,
  TextLink,
  useRememberedRows,
  useRememberedView,
  writeListAddress,
  type ChangeView,
  type FilterGroup,
  type FilterGroupsMenu,
  type RowsPerPage,
  type StandardColumn,
  type StandardTableProps,
} from "@/components/kit"
import { nextSort, pageCount, pageKeeping, pageOf, searchTerms } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { formatDate } from "@/lib/school-calendar"
import { defaultView, filterChipsTwoAcross, inViewOrder, isDefaultView, moveColumn, resetFilters, shownColumns, takesOneValue, textOf, withFilter, type TableFilter, type TableView } from "@/lib/table-board"
import { filtersOnWords, listedValues, parseTableState, passes, seenTable, sortRows, startTable, type FilterNames, type SeenRows, type TablePage, type TableState } from "@/lib/table-page"

// A staff list page on the standard table (#794, #811), wired once for every
// page (#815). The page gives its `TablePage` (lib/table-page.ts) and its
// columns' looks; these two hooks give the list its address, search, filters,
// sort, pages and view, as the props of the kit's own parts. The page places
// the parts, in the order Interviews does, and adds what is its own.

// A page that doesn't say gets none, so a column that needs one stays out.
const NO_PERMISSIONS: readonly Permission[] = []

export type TableAddressState<Row> = {
  /** The page as this person sees it. */
  table: TablePage<Row>
  state: TableState
  /** The words typed in the search, to mark them in the cells. */
  terms: readonly string[]
  set: (changes: Partial<TableState>) => void
  rememberRows: (next: RowsPerPage, show: () => void) => void
}

/**
 * The list's state, which is its address: `set` writes it with replaceState,
 * so nothing goes back to the server. `href` is the page's address for a
 * state, its rows per page always named, so a shared or saved address shows
 * the same rows on any computer. `permissions` are the person's, on a page
 * with a `needsToSee` column; left out, that column doesn't exist here.
 */
export function useTableState<Row>(page: TablePage<Row>, { savedRows, href, permissions = NO_PERMISSIONS }: { savedRows: RowsPerPage; href: (state: TableState) => string; permissions?: readonly Permission[] }): TableAddressState<Row> {
  const params = useSearchParams()
  const table = useMemo(() => seenTable(page, permissions), [page, permissions])
  // The cookie as the browser holds it now, so a list Back brings from the router's cache (with an older savedRows)
  // still shows what was picked last; the server's value only for the first paint.
  const [rowsHere, rememberRows] = useRememberedRows(savedRows)
  const state = useMemo(() => parseTableState(table, params, rowsHere), [table, params, rowsHere])
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  return { table, state, terms, set: (changes) => writeListAddress(state, changes, href), rememberRows }
}

/** The columns on show in the person's order, the same array until one of them changes, so the rows needn't draw again. */
function useDrawnColumns<Column extends { key: string }>(columns: readonly Column[], order: readonly string[], onShow: string): Column[] {
  return useMemo(() => {
    const keys = onShow.split(",")
    return inViewOrder(columns, order).filter((column) => keys.includes(column.key))
  }, [columns, order, onShow])
}

type ListTableProps<Row> = Pick<
  StandardTableProps<Row>,
  "page" | "columns" | "rows" | "allRows" | "filters" | "onFilter" | "sort" | "onSort" | "listValues" | "columnValues" | "optionCount" | "arrange" | "words" | "foot"
>

export type TableList<Row, Column> = {
  /** The columns on show, in the person's order. */
  drawn: Column[]
  /** Every row the search and filters leave, sorted. */
  shown: Row[]
  /** Every filter that is on, in words, for the FilterLine. */
  on: string[]
  clearFilters: () => void
  /** "12 matches", or "" with no search and no filter, for a screen reader. */
  matchWords: string
  /** The empty list's ways back: Clear the search, Clear filters. */
  clearLinks: ReactNode[]
  changeView: Parameters<typeof ChangeView>[0]
  /** The Filter menu of the class and choice columns on show, and the page's own groups after them. The page adds its title. */
  filterMenu: Pick<Parameters<typeof FilterGroupsMenu>[0], "groups" | "onClear" | "clearLabel">
  /** Everything the StandardTable takes from the list. The page adds its label, its rows' names, what opens and what an empty list says. */
  tableProps: ListTableProps<Row>
}

/**
 * The list itself. `columns` are the page's columns as the table draws them,
 * memoised, every one of them, hidden or not. `keep` holds a row in the list
 * whatever the filters say, such as one with changes not saved yet; it keeps
 * its identity until its answer changes. `pageGroups` are Filter menu groups
 * that are no column's, each keyed by the `param` of its `PageFilter`.
 * `filterNames` is what "Filtered by" calls the page's own filters.
 */
export function useTableList<Row, Column extends StandardColumn<Row>>({
  at: { table, state, terms, set, rememberRows },
  columns: every,
  rows,
  savedView,
  keep,
  pageGroups = [],
  filterNames,
}: {
  at: TableAddressState<Row>
  columns: readonly Column[]
  /** Every row of the list, from the server's `seenRows` or `readSeenRows`. */
  rows: SeenRows<Row>
  /** The view cookie's value the server read, so the first paint shows the same columns. */
  savedView: string | undefined
  keep?: (row: Row) => boolean
  pageGroups?: readonly FilterGroup[]
  filterNames?: FilterNames
}): TableList<Row, Column> {
  const columns = useMemo(() => every.filter((column) => table.columns.some((each) => each.key === column.key)), [every, table])
  const [view, rememberView] = useRememberedView(table.viewKey ?? table.key, table.columns, savedView)
  const address = { filters: state.filters, sort: state.sort }
  const onShow = shownColumns(table.columns, view.hidden, address)
  // Change view ticks what is on screen, a column the address shows for this visit included; Default view is on while that or the saved view differs from the defaults.
  const offShow = new Set(table.columns.filter((column) => !onShow.includes(column.key)).map((column) => column.key))
  const drawn = useDrawnColumns(columns, view.order, onShow.join(","))

  // Filtering and sorting use the saved values.
  const shown = useMemo(
    () =>
      sortRows(
        table,
        rows.filter((row) => keep?.(row) || passes(table, row, state, terms)),
        state.sort,
      ),
    [table, rows, state, terms, keep],
  )
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)

  // A new rows per page keeps the first row on screen in view, and this computer remembers it.
  const setRows = (next: RowsPerPage) => {
    rememberRows(next, () => set({ rows: next, page: pageKeeping(from, next) }))
  }
  const setFilter = (key: string, filter: TableFilter | null) => set({ filters: withFilter(state.filters, key, filter) })
  // The list's own columns, as its filters read them: the drawn one may hold another value to save by, such as a staff id under a name.
  const textIn = (key: string, row: Row) => textOf(table.columns.find((column) => column.key === key)!.value(row))

  // Hiding a column takes its filter and sort with it, back to how the page opens; a column the address alone shows hides the same way.
  const hideAll = (keys: readonly string[]) => {
    const filters = resetFilters(table.columns, state.filters, keys)
    const sort = state.sort && keys.includes(state.sort.key) ? null : state.sort
    // A filter or sort taken away changes the list, so it starts again at page 1.
    if (filters !== state.filters || sort !== state.sort) set({ filters, sort, page: 1 })
  }
  const setView = (changes: Partial<TableView>) => rememberView({ ...view, ...changes })

  // The Filter menu gathers the chips of every class and choice column on show.
  const chipColumns = drawn.filter((column) => column.type === "class" || column.type === "choice")
  const groups = chipColumns.map((column): FilterGroup => {
    const filter = state.filters[column.key]
    const none = column.noneOption ? [{ value: "", label: column.noneOption }] : []
    const options = (column.options ?? []).map((option) => ({ value: option, label: option }))
    const all = column.noneLast ? [...options, ...none] : [...none, ...options]
    const one = takesOneValue(column)
    return {
      key: column.key,
      label: column.label,
      hint: one ? undefined : column.type === "class" ? "You can select multiple classes." : "You can select more than one.",
      many: true,
      one,
      look: "grid",
      half: filterChipsTwoAcross(
        column.type,
        all.map((option) => option.label),
      ),
      options: all,
      value: filter && "options" in filter ? filter.options : [],
      onChange: (next: string[]) => setFilter(column.key, next.length ? { options: next } : null),
    }
  })
  const clearMenu = () => {
    const filters = resetFilters(
      table.columns,
      state.filters,
      chipColumns.map((column) => column.key),
    )
    const own = Object.fromEntries(Object.entries(state.own).filter(([param]) => !pageGroups.some((group) => group.key === param)))
    set({ filters, own })
  }
  const clearFilters = () => set({ filters: startTable(table).filters, own: {} })

  const on = filtersOnWords(
    table,
    drawn.map((column) => column.key),
    rows,
    state,
    terms,
    { names: filterNames },
  )
  const search = state.q.trim()
  const matching = search !== "" || on.length > 0
  const [one, many] = table.nouns
  const noun = shown.length === 1 ? one : many

  return {
    drawn,
    shown,
    on,
    clearFilters,
    matchWords: matching ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : "",
    clearLinks: [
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
    ],
    changeView: {
      columns: columns.map((column) => ({ key: column.key, label: column.label, always: column.always })),
      hidden: offShow,
      isDefault: isDefaultView({ ...view, hidden: offShow }, table.columns) && isDefaultView(view, table.columns),
      onToggle: (key, show) => {
        const next = new Set(view.hidden)
        if (show) next.delete(key)
        else next.add(key)
        setView({ hidden: next })
        if (!show) hideAll([key])
      },
      onToggleAll: (show) => {
        const keys = show ? [] : table.columns.filter((column) => !column.always).map((column) => column.key)
        setView({ hidden: new Set(keys) })
        hideAll(keys)
      },
      // The columns shown, their order, their widths and the rows' height, all as they started.
      onReset: () => {
        const next = defaultView(table.columns)
        rememberView(next)
        hideAll([...next.hidden])
      },
    },
    filterMenu: { groups: [...groups, ...pageGroups], onClear: clearMenu, clearLabel: "Clear these filters" },
    tableProps: {
      page,
      columns: drawn,
      rows: pageRows,
      allRows: rows,
      filters: state.filters,
      onFilter: setFilter,
      sort: state.sort,
      onSort: (key) => set({ sort: nextSort(state.sort, key) }),
      // A text column's list: the values of the rows the other filters leave; and every value in the list, for the pick.
      listValues: (key) => listedValues(table, key, rows, state, terms),
      columnValues: (key) => [...new Set(rows.map((row) => textIn(key, row)))],
      // How many rows a choice would leave, the other filters and the search kept.
      optionCount: (key, option) => rows.filter((row) => passes(table, row, state, terms, key) && textIn(key, row) === option).length,
      arrange: {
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
      },
      words: { formatDay: formatDate },
      foot: shown.length > 0 && (
        <ListFoot
          summary={
            <>
              Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{shown.length}</b> {matching ? `matching ${noun}` : noun}
            </>
          }
          pagination={{
            label: `${one[0].toUpperCase()}${one.slice(1)} pages`,
            page,
            pageCount: pageCount(shown.length, state.rows),
            onPage: (each) => set({ page: each }),
            previousLabel: "Previous page",
            nextLabel: "Next page",
            pageLabel: (each) => `Page ${each}`,
          }}
        />
      ),
    },
  }
}
