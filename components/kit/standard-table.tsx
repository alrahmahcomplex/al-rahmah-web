"use client"

import { Popover as BasePopover } from "@base-ui/react/popover"
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react"

import { listedValues, pickFrom } from "@/lib/list-board"
import {
  chipsTwoAcross,
  COLUMN_WIDTH_BOUNDS,
  filterOn,
  ROW_HEIGHT,
  takesOneValue,
  textOf,
  type BoardColumn,
  type CellValue,
  type Range,
  type TableFilter,
  type TableFilters,
  type TableSort,
} from "@/lib/table-board"
import { cn } from "@/lib/utils"

import { RoundButton } from "./button"
import { MonthGrid } from "./calendar"
import { todayIso } from "./dates"
import "./kit.css"
import { ChipPanel, ChoicesPanel, ColumnHeader, FilterChoices } from "./list-tools"
import "./list-tools.css"
import { ScrollBar } from "./scroll-bar"
import { pickColumn, type TablePick } from "./table"
import "./standard-table.css"
import { arrangeTable, type ArrangeHandlers } from "./table-arrange"
import { useDrafts, useRowDrafts, type DraftChange, type DraftStore, type RowDrafts } from "./table-drafts"
import { DateRangePanel, NumberRangePanel } from "./table-filters"
import { useFitWidths, wordsWidth } from "./table-fit"
import { showReasons } from "./table-reason"
import { ConfirmPopup } from "./table-save"
import { toast } from "./toast"
import { ColumnValuePanel } from "./value-list"

// The standard table (spec #794, prototype v10): every list page's table. Each
// column has a type (lib/table-board.ts) that picks its filter, its sort and
// its editor. The card fills what its parent leaves: the column names stay at
// the top, only the rows scroll, and the kit's ScrollBar runs down the card's
// right edge and, turned sideways, under its bottom edge. The row's name stays
// on the left, with a faint line once columns slide under it; on a phone
// nothing stays, so the other columns keep their room.
//
// A cell is one line: a value too long for its column is cut off. Every
// column starts at its fit width, its longest value of the whole list
// (table-fit.tsx), and every row is 42px tall. In edit mode the person sets a
// column's width, its place and the rows' height by hand (table-arrange.ts).
//
// In edit mode (laptops only) a cell is changed in place: text and numbers in
// the cell, classes and choices as chips, days on the calendar, each under the
// cell. Enter, Tab or a pick finishes and stays on the cell; Escape puts it
// back; the arrow keys move between the cells that can be changed. A changed
// cell is lavender, a wrong one red, saying why on hover and while the
// keyboard is on it (table-reason.ts). The changes wait in a
// draft store (table-drafts.ts) until the page's Save bar saves them. The page
// says what may be edited (`editable`, `blockedWhy`, `check`, `afterEdit`);
// the table holds no permission or business rule of its own.

/** A row's value in a column, with its change if it has one. */
export type CellGetter = (key: string) => CellValue

export type SortWords = { lowest: string; highest: string; usual: string }

export type StandardColumn<Row> = BoardColumn<Row> & {
  /** The column's name, on its heading and in Change view. */
  label: string
  /** About how wide its longest value is, in px: the first paint's width, before the browser has measured the values. */
  width: number
  /** The words a cell shows, when `cell` writes the value another way (a date, a %): the fit width goes by them. */
  words?: (row: Row, value: CellValue) => string
  /** What a cell shows; the value as text, or `noneLabel` in Slate Quiet, when left out. */
  cell?: (row: Row, value: CellValue) => ReactNode
  /** What a cell with no value says, such as "Not yet"; a text column's filter lists it under the same words. "–" when left out. */
  noneLabel?: string
  /** Date: whether the day the cell shows, a change waiting in it included, has passed with something still to do. The date is red, and a screen reader says "overdue" after it. Not asked of an empty cell. */
  overdue?: (row: Row, day: string) => boolean
  /** Number: whole shillings, so the filter's boxes read "TZS 3,900,000". `placeholders` stay plain digits. */
  money?: boolean
  /** `end` right-aligns: scores and money. */
  align?: "end"
  /** Stays on the left while the others slide under it: the row's name. It names its row. */
  frozen?: boolean
  /** Change view can't hide it. */
  always?: boolean
  /** Hidden until shown in Change view. */
  hidden?: boolean
  /** The sort button's words; "lowest first", "highest first" and "back to the usual order" when left out. */
  sortWords?: SortWords
  /** Class and choice: the words a chip shows for an option; the option itself when left out. */
  optionLabel?: (option: string) => string
  /** Class and choice: a chip for no value, such as "No result yet", first; `noneLast` puts it last ("Not given"). */
  noneOption?: string
  noneLast?: boolean
  /** Number: the faint words in the From and To boxes. */
  placeholders?: readonly [string, string]
  /** Date: the first and last days the filter offers. */
  dayBounds?: { min?: string; max?: string }
  /** The person may change this column (the page decides, from their permissions). */
  editable?: boolean
  /** Why a column no one can change is locked, said on its lock ("Given by the system"). */
  lockWhy?: string
  /** Why this row's cell can't be changed now, said in a toast when it is pressed; null when it can. */
  blockedWhy?: (row: Row, get: CellGetter) => string | null
  /** How the cell is changed; by type when left out (text and number in the cell, class and choice chips, date calendar). A function opens the page's own sheet. */
  editor?: "inline" | "chips" | "calendar" | ((row: Row) => void)
  /** Class and choice: the options a row's editor offers, when fewer than the filter's (such as only the classes of the schools the person sees). */
  editOptions?: (row: Row) => readonly string[]
  /** Class and choice: a chip for no value, last in the row's editor ("No result yet"). Picking it empties the cell. */
  editNone?: string
  /** A question to ask before a pick is kept, such as taking a saved result back; null when the pick is kept at once. */
  askFirst?: (row: Row, to: CellValue, get: CellGetter) => EditQuestion | null
  /** Calendar: the first and last days a row's cell may take. */
  editBounds?: (row: Row, get: CellGetter) => { min?: string; max?: string }
  /** Inline: the value typed; text goes to capitals with single spaces, numbers to a number, empty to nothing. */
  parse?: (text: string) => CellValue
}

/** What a pick asks first: the question, and the words of its two buttons. */
export type EditQuestion = { title: string; yes: string; no: string }

export type TableEditing<Row> = {
  store: DraftStore
  /** What is wrong with a cell of a changed row now, said beside it on hover; null when nothing is. */
  check?: (row: Row, key: string, get: CellGetter) => string | null
  /** The other changes one brings, such as today's date with a first result. */
  afterEdit?: (row: Row, key: string, to: CellValue, get: CellGetter) => DraftChange[]
  /** Cells the last save refused, by row and column, with why. */
  refused?: Readonly<Record<string, Readonly<Record<string, string>>>>
  /** Told after a cell is changed in the table, so the page can drop that cell's refusal. */
  onEdit?: (id: string, key: string) => void
  /** Says why a cell can't be changed; an info toast when left out. */
  onBlocked?: (why: string) => void
  /** Every column, hidden ones too, so `check` and `afterEdit` read a hidden column's value. The columns drawn when left out. */
  columns?: readonly StandardColumn<Row>[]
}

/** The person's own widths and row height, and what a drag in edit mode changes. Without it nothing can be dragged. */
export type TableArranging = Omit<ArrangeHandlers, "onStart"> & {
  /** The widths set by dragging, by column; the others stand at their fit width. */
  widths: Readonly<Record<string, number>>
  rowHeight: number
}

export type TableWords = {
  /** How a day is written in a filter, such as "25 Sep". */
  formatDay: (day: string) => string
  anyDate: string
  showEvery: (label: string) => string
  classHint: string
  cantEdit: string
  locked: (why: string) => string
  of: (label: string, row: string) => string
}

export const TABLE_WORDS: TableWords = {
  formatDay: (day) => day,
  anyDate: "Any date",
  showEvery: (label) => `Show every ${label.toLowerCase()}`,
  classHint: "You can select multiple classes.",
  cantEdit: "You can’t edit this column",
  locked: (why) => `Can’t be edited: ${why}`,
  of: (label, row) => `${label} of ${row}`,
}

const SORT_WORDS: SortWords = {
  lowest: "lowest first",
  highest: "highest first",
  usual: "back to the usual order",
}

// ---------- widths ----------

// A heading's room around its name (from v10): the cell's padding, the name button's, the dot while
// filtered, the sort button, and the lock in edit mode.
const CELL_PAD = 28
const CELL_PAD_PHONE = 20
const LOCK_ROOM = 17
const DOT_ROOM = 11
const SORT_ROOM = 2 + 20 + 6

/** Each heading's own width, measured once the fonts are in; null on the server and the first paint. */
function useHeadingWidths(labels: readonly string[]): Record<string, number> | null {
  const [widths, setWidths] = useState<Record<string, number> | null>(null)
  const key = labels.join("\u0000")
  useEffect(() => {
    let live = true
    const measure = () => {
      if (!live) return
      const next: Record<string, number> = {}
      for (const label of key.split("\u0000")) {
        next[label] = Math.ceil(wordsWidth(label, "600 12px"))
      }
      setWidths(next)
    }
    measure()
    document.fonts?.ready.then(measure).catch(() => {})
    return () => {
      live = false
    }
  }, [key])
  return widths
}

/** A column's fit width: never narrower than its heading needs. Only edit mode's lock widens a column as the pencil is pressed. */
export function columnWidth(width: number, textWidth: number | undefined, { locked, filtered, phone = false }: { locked: boolean; filtered: boolean; phone?: boolean }): number {
  if (textWidth === undefined) return width
  return Math.max(COLUMN_WIDTH_BOUNDS.min, width, (phone ? CELL_PAD_PHONE : CELL_PAD) + (locked ? LOCK_ROOM : -6) + 12 + textWidth + (filtered ? DOT_ROOM : 0) + SORT_ROOM)
}

// ---------- cells ----------

const isTyped = <Row,>(column: StandardColumn<Row>) => editorOf(column) === "inline"

function editorOf<Row>(column: StandardColumn<Row>): StandardColumn<Row>["editor"] {
  if (column.editor) return column.editor
  if (column.type === "text" || column.type === "number") return "inline"
  if (column.type === "date") return "calendar"
  return "chips"
}

function parseTyped<Row>(column: StandardColumn<Row>, text: string): CellValue {
  if (column.parse) return column.parse(text)
  const trimmed = text.trim()
  if (trimmed === "") return null
  if (column.type === "number") {
    const number = Number(trimmed)
    return Number.isFinite(number) ? number : trimmed
  }
  return trimmed.toUpperCase().replace(/\s+/g, " ")
}

/** A cell's value as the column draws it. */
const drawCell = <Row,>(column: StandardColumn<Row>, row: Row, value: CellValue): ReactNode => (column.cell ? column.cell(row, value) : defaultCell(column, value))

function defaultCell<Row>(column: StandardColumn<Row>, value: CellValue): ReactNode {
  if (value === null || value === "") return <span className="kit-st-none">{column.noneLabel ?? "–"}</span>
  return column.optionLabel && typeof value === "string" ? column.optionLabel(value) : textOf(value)
}

type Active = { id: string; key: string } | null

type RowProps<Row> = {
  row: Row
  id: string
  columns: readonly StandardColumn<Row>[]
  editing: boolean
  /** The rows' height can be dragged: each cell has the line under it. */
  sizing: boolean
  store: DraftStore | null
  /** The column whose editor is open in this row, or null. */
  active: string | null
  /** The cell the keyboard reaches the rows by in edit mode (the first one that can be changed), in this row only. */
  entry: string | null
  refused: Readonly<Record<string, string>> | undefined
  /** The columns the row's rules read: every column, hidden ones too. */
  ruleColumns: readonly StandardColumn<Row>[]
  picked: boolean
  pickCell: ReactNode
  open: boolean
  canOpen: boolean
  rowLabel: (row: Row) => string
  check: ((row: Row, key: string, get: CellGetter) => string | null) | undefined
  actions: RefObject<RowActions<Row>>
}

// What a row does when pressed, kept up to date after each draw, so the rows needn't draw again for it.
type RowActions<Row> = {
  open: (row: Row) => void
  press: (row: Row, column: StandardColumn<Row>, get: CellGetter) => void
  commit: (row: Row, column: StandardColumn<Row>, to: CellValue, get: CellGetter, stay: boolean, answered?: boolean) => void
  close: (id: string, key: string, stay: boolean) => void
}

function getterOf<Row>(row: Row, columns: readonly StandardColumn<Row>[], drafts: RowDrafts | undefined): CellGetter {
  return (key) => {
    if (drafts && key in drafts) return drafts[key].to
    const column = columns.find((each) => each.key === key)
    return column ? column.value(row) : null
  }
}

function StandardRowInner<Row>({
  row,
  id,
  columns,
  editing,
  sizing,
  store,
  active,
  entry,
  refused,
  ruleColumns,
  picked,
  pickCell,
  open,
  canOpen,
  rowLabel,
  check,
  actions,
}: RowProps<Row>) {
  const drafts = useRowDrafts(store, id)
  const get = getterOf(row, ruleColumns, drafts)
  const changed = !!drafts
  const opens = canOpen && !editing
  return (
    <tr
      data-row={id}
      className={opens ? "kit-tr-open" : undefined}
      data-picked={picked ? "" : undefined}
      data-open={open ? "" : undefined}
      tabIndex={opens ? 0 : undefined}
      aria-label={opens ? rowLabel(row) : undefined}
      onClick={opens ? () => actions.current.open(row) : undefined}
      onKeyDown={
        opens
          ? (event) => {
              if (event.key === "Enter" && event.target === event.currentTarget) actions.current.open(row)
            }
          : undefined
      }
    >
      {pickCell}
      {columns.map((column) => {
        const value = get(column.key)
        const draft = drafts?.[column.key]
        // A wrong value shows over a refusal; a refusal shows only while the cell still holds the refused change.
        const wrong = editing ? ((changed && check ? check(row, column.key, get) : null) ?? (draft ? refused?.[column.key] : null) ?? null) : null
        const canEdit = editing && !!column.editable
        const overdue = column.type === "date" && typeof value === "string" && value !== "" && !!column.overdue?.(row, value)
        const Cell = column.frozen ? "th" : "td"
        return (
          <Cell
            key={column.key}
            scope={column.frozen ? "row" : undefined}
            data-cell={column.key}
            data-align={column.align}
            data-overdue={overdue ? "" : undefined}
            data-frozen={column.frozen ? "" : undefined}
            data-ed={canEdit ? "" : undefined}
            data-draft={draft && editing ? "" : undefined}
            data-wrong={wrong ? "" : undefined}
            data-why={wrong ?? undefined}
            data-act={active === column.key ? "" : undefined}
            tabIndex={canEdit ? (entry === column.key ? 0 : -1) : undefined}
            onClick={canEdit && active !== column.key ? () => actions.current.press(row, column, get) : undefined}
            onKeyDown={
              canEdit && active !== column.key
                ? (event) => {
                    if (event.key === "Enter" && event.target === event.currentTarget) {
                      event.preventDefault()
                      actions.current.press(row, column, get)
                    }
                  }
                : undefined
            }
          >
            {active === column.key && isTyped(column) ? (
              <TypedEditor row={row} column={column} value={value} get={get} actions={actions} label={TABLE_WORDS.of(column.label, rowLabel(row))} id={id} />
            ) : (
              <span className="kit-st-cv">{drawCell(column, row, value)}</span>
            )}
            {overdue && <span className="sr-only">, overdue</span>}
            {wrong && <small className="sr-only">{wrong}</small>}
            {draft && editing && !wrong && <span className="sr-only">, changed</span>}
            {active === column.key && !isTyped(column) && (
              <PopEditor row={row} column={column} value={value} get={get} actions={actions} label={TABLE_WORDS.of(column.label, rowLabel(row))} id={id} />
            )}
            {sizing && <i className="kit-st-rowline" data-row-line="" aria-hidden="true" />}
          </Cell>
        )
      })}
    </tr>
  )
}

const StandardRow = memo(StandardRowInner) as typeof StandardRowInner

type EditorProps<Row> = {
  row: Row
  id: string
  column: StandardColumn<Row>
  value: CellValue
  get: CellGetter
  actions: RefObject<RowActions<Row>>
  label: string
}

/** Text and numbers, typed in the cell. Enter or Tab keeps it and stays on the cell; Escape puts it back; a click away keeps it. */
function TypedEditor<Row>({ row, column, value, get, actions, label, id }: EditorProps<Row>) {
  const [text, setText] = useState(textOf(value))
  const done = useRef(false)
  const finish = (keep: boolean, stay: boolean) => {
    if (done.current) return
    done.current = true
    // The same text kept still commits the value as it is, so a refused cell can be confirmed again.
    if (keep) actions.current.commit(row, column, text !== textOf(value) ? parseTyped(column, text) : value, get, stay)
    else actions.current.close(id, column.key, stay)
  }
  return (
    <input
      className="kit-st-in-text"
      data-upper={column.type === "text" && !column.parse ? "" : undefined}
      autoFocus
      value={text}
      inputMode={column.type === "number" ? "decimal" : undefined}
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setText(event.target.value)}
      // A click away keeps a change; only Enter or Tab confirms the same text again (a refused cell's value).
      onBlur={() => finish(text !== textOf(value), false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          finish(false, true)
        } else if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault()
          finish(true, true)
        }
      }}
    />
  )
}

/** Chips or the calendar, under the cell. A pick finishes and stays on the cell; Escape puts it back. */
function PopEditor<Row>({ row, column, value, get, actions, label, id }: EditorProps<Row>) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [cell, setCell] = useState<Element | null>(null)
  useLayoutEffect(() => setCell(anchor.current?.closest("td, th") ?? null), [])
  const kind = editorOf(column)
  const pick = (to: CellValue) => actions.current.commit(row, column, to, get, true)
  const bounds = column.editBounds?.(row, get) ?? {}
  const choices = (column.editOptions?.(row) ?? column.options ?? []).map((option) => ({ value: option, label: column.optionLabel?.(option) ?? option }))
  if (column.editNone) choices.push({ value: "", label: column.editNone })
  return (
    <>
      <span ref={anchor} hidden />
      {cell && (
        <BasePopover.Root
          open
          modal="trap-focus"
          onOpenChange={(open, details) => {
            if (!open) actions.current.close(id, column.key, details.reason === "escape-key")
          }}
        >
          <BasePopover.Portal>
            <BasePopover.Positioner anchor={cell} side="bottom" align="start" sideOffset={6} collisionPadding={16} className="kit-pop-pos">
              <BasePopover.Popup aria-label={label} className={cn("kit-pop kit-st-edpop", column.type === "class" && "kit-st-edwide")} data-pop={kind === "calendar" ? "calendar" : "framed"} finalFocus={false}>
                <p className="kit-fgroup-h" aria-hidden="true">
                  {column.label}
                </p>
                {kind === "calendar" ? (
                  <MonthGrid value={typeof value === "string" ? value : ""} onPick={pick} min={bounds.min} max={bounds.max} autoFocus />
                ) : (
                  <FilterChoices
                    label={column.label}
                    look="grid"
                    noAll
                    half={chipsTwoAcross(
                      column.type,
                      choices.map((choice) => choice.label),
                    )}
                    options={choices}
                    value={typeof value === "string" ? value : ""}
                    onChange={(option) => pick(option === "" ? null : option)}
                  />
                )}
              </BasePopover.Popup>
            </BasePopover.Positioner>
          </BasePopover.Portal>
        </BasePopover.Root>
      )}
    </>
  )
}

// ---------- the table ----------

export type StandardTableProps<Row> = {
  /** The table's name for a screen reader, such as "Interviews for 2027". */
  label: string
  /** The columns on show, in order (shownColumns gives them from the view). */
  columns: readonly StandardColumn<Row>[]
  /** The rows of this page, filtered, sorted and cut to the page. */
  rows: readonly Row[]
  /** Every row the list holds, whatever the filters say and the page shows: the columns fit their longest value. This page's rows when left out. */
  allRows?: readonly Row[]
  rowKey: (row: Row) => string
  filters: TableFilters
  onFilter: (key: string, filter: TableFilter | null) => void
  sort: TableSort | null
  onSort: (key: string) => void
  /** A text column's values for its tick-box list: the rows the other filters leave, every value the pick names included. */
  listValues: (key: string) => string[]
  /** A text column's values in every row, whatever the filters say: the pick is made over them, so a value the list leaves out keeps its tick. */
  columnValues: (key: string) => string[]
  /** How many rows hold a choice column's option ("" for no value) among those the other filters leave, said beside it in the filter. */
  optionCount?: (key: string, option: string) => number
  /** Today, "YYYY-MM-DD", for a date filter's Today; this computer's when left out. */
  today?: string
  /** Opens a row's sheet; not in edit mode. */
  onOpen?: (row: Row) => void
  /** A row's name, such as the student's. Pass functions that keep their identity (declared outside the page, or useCallback), and memoised columns, so a change redraws only its own row. */
  rowLabel: (row: Row) => string
  /** The row whose sheet is open, by key. */
  openKey?: string | null
  /** Ticking rows; the box column hides in edit mode. */
  pick?: TablePick<Row>
  /** What shows under the headings with no rows (an EmptyState). */
  empty?: ReactNode
  /** Under the card: the list foot. */
  foot?: ReactNode
  /** Edit mode is on: the page's pencil is pressed. */
  editing?: boolean
  edit?: TableEditing<Row>
  /** The person's own view: the widths, the order and the rows' height they set by hand in edit mode (`useRememberedView`). */
  arrange?: TableArranging
  words?: Partial<TableWords>
  /** The page on show. When it changes, the rows go back to the top, so every list that turns a page starts at its first row. */
  page?: number
  className?: string
}

/**
 * The standard table (spec #794): a card that fills what its parent leaves,
 * the column names at the top, the rows scrolling under them, the list foot
 * under the card. See the file's head for what each part does.
 */
export function StandardTable<Row>({
  label,
  columns,
  rows,
  allRows = rows,
  rowKey,
  filters,
  onFilter,
  sort,
  onSort,
  listValues,
  columnValues,
  optionCount,
  today,
  onOpen,
  rowLabel,
  openKey,
  pick,
  empty,
  foot,
  editing = false,
  edit,
  arrange,
  words: wordsProp,
  page,
  className,
}: StandardTableProps<Row>) {
  const words = { ...TABLE_WORDS, ...wordsProp }
  const scroll = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLTableSectionElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<Active>(null)
  // The question a pick asks before it is kept; `open` goes first, so its words stay while it leaves.
  const [asked, setAsked] = useState<(EditQuestion & { open: boolean; id: string; key: string; onYes: () => void }) | null>(null)
  // The column whose filter is open.
  const [filtering, setFiltering] = useState<string | null>(null)
  // On a phone nothing stays on the left (CSS): the name and the tick boxes scroll with the row.
  const phone = useNarrowScreen()
  // The tick boxes hide in edit mode.
  const showPick = !!pick && !editing
  const store = edit?.store ?? null

  // Leaving edit mode closes an open editor.
  const [wasEditing, setWasEditing] = useState(editing)
  if (wasEditing !== editing) {
    setWasEditing(editing)
    setActive(null)
  }

  const textWidths = useHeadingWidths(columns.map((column) => column.label))
  const drafts = useDrafts(store)
  const { widths: fit, measure } = useFitWidths(columns, allRows, rowKey, drafts, drawCell)
  const widths = columns.map(
    (column) =>
      // A width the person dragged wins, however narrow; its values are cut off.
      arrange?.widths[column.key] ??
      columnWidth(fit?.[column.key] ?? column.width, textWidths?.[column.label], {
        locked: editing && !column.editable,
        filtered: filterOn(filters[column.key]),
        phone,
      }),
  )
  const arranging = editing && !!arrange
  const pickWidth = showPick ? 48 : 0
  const tableWidth = widths.reduce((sum, width) => sum + width, pickWidth)
  const frozenAt = phone ? -1 : columns.findIndex((column) => column.frozen)
  const pinAt = frozenAt > 0 ? widths.slice(0, frozenAt).reduce((sum, width) => sum + width, 0) : 0

  const cellOf = useCallback(
    (id: string, key: string) => scroll.current?.querySelector<HTMLElement>(`tr[data-row="${CSS.escape(id)}"] [data-cell="${CSS.escape(key)}"]`) ?? null,
    [],
  )
  const focusCell = useCallback(
    (id: string, key: string) => {
      requestAnimationFrame(() => cellOf(id, key)?.focus({ preventScroll: false }))
    },
    [cellOf],
  )
  const closeAsked = () => setAsked((now) => now && { ...now, open: false })

  const actions = useRef<RowActions<Row>>({
    open: () => {},
    press: () => {},
    commit: () => {},
    close: () => {},
  })
  useLayoutEffect(() => {
    actions.current = {
      open: (row) => onOpen?.(row),
      press: (row, column, get) => {
        const why = column.blockedWhy?.(row, get)
        if (why) {
          ;(edit?.onBlocked ?? ((reason: string) => toast(reason, { tone: "info" })))(why)
          return
        }
        const editor = editorOf(column)
        if (typeof editor === "function") return editor(row)
        setActive({ id: rowKey(row), key: column.key })
      },
      commit: (row, column, to, get, stay, answered) => {
        const id = rowKey(row)
        const question = answered || to === get(column.key) ? null : column.askFirst?.(row, to, get)
        if (question) {
          setActive(null)
          setAsked({ ...question, open: true, id, key: column.key, onYes: () => actions.current.commit(row, column, to, get, stay, true) })
          return
        }
        // A refused cell's change starts again from the value saved now (a colleague's), even when the same value is picked again.
        const refused = !!store?.row(id)?.[column.key] && !!edit?.refused?.[id]?.[column.key]
        if (store && (to !== get(column.key) || refused)) {
          if (refused) store.drop(id, column.key)
          const after = edit?.afterEdit?.(row, column.key, to, (key) => (key === column.key ? to : get(key))) ?? []
          // So do the refused cells it changes with it, such as the score a reset empties.
          const rewritten = after.filter((change) => edit?.refused?.[change.id]?.[change.key])
          for (const change of rewritten) store.drop(change.id, change.key)
          store.set([{ id, key: column.key, from: column.value(row), to }, ...after])
          for (const change of [{ id, key: column.key }, ...rewritten]) edit?.onEdit?.(change.id, change.key)
        }
        setActive(null)
        if (stay) focusCell(id, column.key)
      },
      close: (id, key, stay) => {
        setActive(null)
        if (stay) focusCell(id, key)
      },
    }
  })

  // The column names stay in view; the vertical bar runs beside the rows only.
  useEffect(() => {
    const thead = head.current
    const box = wrap.current
    if (!thead || !box || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => box.style.setProperty("--kit-st-head", `${thead.offsetHeight}px`))
    watch.observe(thead)
    return () => watch.disconnect()
  }, [])

  // A new page starts at its first row: only the rows scroll, so the card's scroll area goes back to the top.
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [page])

  // The empty state stays centred in the part of a wide table that shows.
  useEffect(() => {
    const body = scroll.current
    if (!body || typeof ResizeObserver === "undefined") return
    const fit = () => body.style.setProperty("--kit-tw-w", `${body.clientWidth}px`)
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(body)
    return () => watch.disconnect()
  }, [])

  // Once columns slide under the frozen one, its faint line shows.
  useEffect(() => {
    const body = scroll.current
    const box = wrap.current
    if (!body || !box) return
    const mark = () => box.toggleAttribute("data-pinned", frozenAt >= 0 && body.scrollLeft > pinAt)
    mark()
    body.addEventListener("scroll", mark, { passive: true })
    return () => body.removeEventListener("scroll", mark)
  }, [frozenAt, pinAt])

  // A cell that takes focus is never left under the frozen column.
  useEffect(() => {
    const body = scroll.current
    if (!body || frozenAt < 0) return
    const clear = (event: FocusEvent) => {
      const cell = (event.target as HTMLElement).closest<HTMLElement>("td, th")
      if (!cell || cell.hasAttribute("data-frozen") || cell.hasAttribute("data-pick")) return
      const frozen = cell.parentElement?.querySelector<HTMLElement>("[data-frozen]")
      if (!frozen) return
      const under = frozen.getBoundingClientRect().right - cell.getBoundingClientRect().left
      if (under > 0) body.scrollLeft -= under
    }
    body.addEventListener("focusin", clear)
    return () => body.removeEventListener("focusin", clear)
  }, [frozenAt])

  // The widths, the order and the rows' height, dragged by hand.
  const dragged = useRef<ArrangeHandlers | null>(null)
  useLayoutEffect(() => {
    dragged.current = arrange
      ? {
          onWidth: arrange.onWidth,
          onMove: arrange.onMove,
          onRowHeight: arrange.onRowHeight,
          onStart: () => {
            // What is being typed is kept, as with any click away.
            if (document.activeElement instanceof HTMLElement && wrap.current?.contains(document.activeElement)) document.activeElement.blur()
            setActive(null)
            setFiltering(null)
          },
        }
      : null
  })
  useEffect(() => {
    if (arranging && wrap.current) return arrangeTable(wrap.current, () => dragged.current!)
  }, [arranging])

  // A red cell says why beside it.
  useEffect(() => {
    if (editing && scroll.current) return showReasons(scroll.current)
  }, [editing])

  // The arrow keys move between the cells that can be changed.
  const arrows = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    if (!editing || active || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return
    const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-ed]")
    if (!cell || cell !== event.target) return
    const tr = cell.closest("tr")
    const body = tr?.parentElement
    if (!tr || !body) return
    let next: HTMLElement | null = null
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const cells = Array.from(tr.querySelectorAll<HTMLElement>("[data-ed]"))
      next = cells[cells.indexOf(cell) + (event.key === "ArrowRight" ? 1 : -1)] ?? null
    } else {
      const rowsList = Array.from(body.querySelectorAll<HTMLTableRowElement>("tr[data-row]"))
      const step = event.key === "ArrowDown" ? 1 : -1
      for (let at = rowsList.indexOf(tr) + step; at >= 0 && at < rowsList.length && !next; at += step) {
        next = rowsList[at].querySelector<HTMLElement>(`[data-ed][data-cell="${CSS.escape(cell.dataset.cell ?? "")}"]`)
      }
    }
    if (next) {
      event.preventDefault()
      next.focus()
    }
  }

  const pickHead = showPick && pick ? pickColumn(pick, [...rows], rowKey) : null
  // In edit mode the keyboard comes into the rows at the first cell that can be changed; the arrows go on from there.
  const entryKey = editing ? (columns.find((column) => column.editable)?.key ?? null) : null
  const entryRow = entryKey && rows.length ? rowKey(rows[0]) : null
  // With no row or cell to focus, the scroll area takes the keyboard, so it can be scrolled.
  const scrollFocus = !onOpen && !entryKey
  const style = { "--kit-st-frz": `${pickWidth}px`, "--kit-st-row": `${arrange?.rowHeight ?? ROW_HEIGHT}px` } as CSSProperties

  return (
    <div className={cn("kit-st", className)}>
      {measure}
      <div ref={wrap} className="kit-st-wrap">
        <div className="kit-card kit-st-card">
          <div
            ref={scroll}
            className="kit-st-scroll"
            role={scrollFocus ? "region" : undefined}
            aria-label={scrollFocus ? label : undefined}
            tabIndex={scrollFocus ? 0 : undefined}
          >
            <div className="kit-st-inner">
              <table className="kit-tbl kit-st-tbl" data-editing={editing ? "" : undefined} style={{ ...style, width: tableWidth, minWidth: "100%" }}>
                <caption className="sr-only">{label}</caption>
                <colgroup>
                  {showPick && <col style={{ width: 48 }} />}
                  {columns.map((column, i) => (
                    <col key={column.key} style={{ width: widths[i] }} />
                  ))}
                </colgroup>
                <thead ref={head}>
                  <tr>
                    {pickHead && (
                      <th scope="col" className="kit-pick" data-pick="">
                        {pickHead.header}
                      </th>
                    )}
                    {columns.map((column) => (
                      <th
                        key={column.key}
                        scope="col"
                        data-col={column.key}
                        data-align={column.align}
                        data-frozen={column.frozen ? "" : undefined}
                        aria-sort={sort?.key === column.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                      >
                        <ColumnHeader
                          label={column.label}
                          sort={sort?.key === column.key ? sort.dir : null}
                          onSort={() => onSort(column.key)}
                          sortWords={column.sortWords ?? SORT_WORDS}
                          filterOn={filterOn(filters[column.key])}
                          filterWide={column.type === "date"}
                          open={filtering === column.key}
                          onOpenChange={(open) => setFiltering(open ? column.key : null)}
                          lock={editing && !column.editable ? (column.lockWhy ?? "") : undefined}
                          filter={(close) => (
                            <ColumnFilter
                              column={column}
                              filter={filters[column.key]}
                              onFilter={(next) => onFilter(column.key, next)}
                              values={listValues}
                              whole={columnValues}
                              count={optionCount}
                              today={today}
                              words={words}
                              close={close}
                            />
                          )}
                        />
                        {arranging && <span className="kit-st-widthline" data-width-line="" aria-hidden="true" />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody onKeyDown={arrows}>
                  {rows.map((row) => {
                    const id = rowKey(row)
                    return (
                      <StandardRow
                        key={id}
                        row={row}
                        id={id}
                        columns={columns}
                        editing={editing}
                        sizing={arranging}
                        store={store}
                        active={active?.id === id ? active.key : null}
                        entry={entryRow === id ? entryKey : null}
                        refused={edit?.refused?.[id]}
                        ruleColumns={edit?.columns ?? columns}
                        picked={showPick && !!pick?.picked.has(id)}
                        pickCell={
                          pickHead ? (
                            <td className="kit-pick" data-pick="">
                              {pickHead.cell(row)}
                            </td>
                          ) : null
                        }
                        open={openKey === id}
                        canOpen={!!onOpen}
                        rowLabel={rowLabel}
                        check={edit?.check}
                        actions={actions}
                      />
                    )
                  })}
                  {rows.length === 0 && empty && (
                    <tr className="kit-tr-empty">
                      <td colSpan={columns.length + (showPick ? 1 : 0)}>
                        <div className="kit-tr-empty-in">{empty}</div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <ScrollBar target={scroll} />
        <ScrollBar target={scroll} axis="x" />
      </div>
      {foot && <div className="kit-st-foot">{foot}</div>}
      <ConfirmPopup
        look="question"
        open={asked?.open ?? false}
        title={asked?.title ?? ""}
        actions={[
          {
            label: asked?.yes ?? "",
            onClick: () => {
              asked?.onYes()
              closeAsked()
            },
          },
          { label: asked?.no ?? "", onClick: closeAsked },
        ]}
        onCancel={closeAsked}
        finalFocus={() => (asked ? cellOf(asked.id, asked.key) : null)}
      />
    </div>
  )
}

/** The filter under a column's name, by the column's type. */
function ColumnFilter<Row>({
  column,
  filter,
  onFilter,
  values,
  whole,
  count,
  today,
  words,
  close,
}: {
  column: StandardColumn<Row>
  filter: TableFilter | undefined
  onFilter: (filter: TableFilter | null) => void
  values: (key: string) => string[]
  whole: (key: string) => string[]
  count: ((key: string, option: string) => number) | undefined
  today: string | undefined
  words: TableWords
  close: () => void
}) {
  const clearLabel = column.type === "date" ? words.anyDate : words.showEvery(column.label)
  const range: Range | null = filter && "range" in filter ? filter.range : null
  if (column.type === "text") {
    const pick = filter && "pick" in filter ? filter.pick : null
    // A ticked value the other filters now leave out stays in the list, so the next tick keeps it.
    const listed = listedValues(values(column.key), pick)
    const picked = pick === null ? null : pick.keep ? pick.values : listed.filter((value) => !pick.values.includes(value))
    return (
      <ColumnValuePanel
        label={column.label}
        values={listed}
        value={picked}
        onChange={(next) => {
          // Every value on show ticked is that, not the reset: a value the list doesn't offer keeps what the pick said of it,
          // and the shorter form is chosen over the whole column (pickFrom).
          const kept = pickFrom(next ?? listed, listed, whole(column.key), pick)
          onFilter(kept ? { pick: kept } : null)
        }}
        onReset={() => onFilter(null)}
        canReset={pick !== null}
        noneLabel={column.noneOption ?? column.noneLabel}
        clearLabel={clearLabel}
        onDone={close}
      />
    )
  }
  if (column.type === "date") {
    return (
      <DateRangePanel
        label={column.label}
        value={range}
        onChange={(next) => onFilter(next ? { range: next } : null)}
        formatDay={words.formatDay}
        min={column.dayBounds?.min}
        max={column.dayBounds?.max}
        clearLabel={clearLabel}
        onDone={close}
        column={{ today: today ?? todayIso() }}
      />
    )
  }
  if (column.type === "number") {
    return (
      <NumberRangePanel
        label={column.label}
        value={range}
        onChange={(next) => onFilter(next ? { range: next } : null)}
        placeholders={column.placeholders}
        clearLabel={clearLabel}
        canReset={filterOn(filter) || (!!range && (range.from !== "" || range.to !== ""))}
        onDone={close}
        column
        money={column.money}
      />
    )
  }
  const picked = filter && "options" in filter ? filter.options : []
  const choices = (column.options ?? []).map((option) => ({ value: option, label: column.optionLabel?.(option) ?? option }))
  if (column.type === "class") {
    return (
      <ChipPanel
        label={column.label}
        hint={words.classHint}
        options={choices}
        value={picked}
        onChange={(next) => onFilter(next.length ? { options: next } : null)}
        clearLabel={clearLabel}
        onDone={close}
        column
      />
    )
  }
  const none = column.noneOption ? [{ value: "", label: column.noneOption }] : []
  const one = takesOneValue(column)
  return (
    <ChoicesPanel
      label={column.label}
      many
      one={one}
      options={(column.noneLast ? [...choices, ...none] : [...none, ...choices]).map((option) => ({ ...option, count: count?.(column.key, option.value) }))}
      value={picked}
      onChange={(next) => {
        onFilter(next.length ? { options: next } : null)
        // One value is the whole answer; All leaves the list open.
        if (one && next.length) close()
      }}
      clearLabel={clearLabel}
      onDone={close}
      column
    />
  )
}

/**
 * The page's pencil (prototype v10): a 44px round button after Filter,
 * filling indigo while edit mode is on. Hidden on a phone, where the table
 * can't be edited; show it only when the person may change a column.
 */
export function EditTableButton({
  on,
  onChange,
  disabled = false,
  label = "Edit the table",
  stopLabel = "Stop editing the table",
}: {
  on: boolean
  onChange: (on: boolean) => void
  /** Off while something else the table does runs, such as sending results. */
  disabled?: boolean
  label?: string
  stopLabel?: string
}) {
  return <RoundButton icon="pen" label={on ? stopLabel : label} aria-pressed={on} className="kit-st-pen" disabled={disabled} onClick={() => onChange(!on)} />
}

/** Whether the screen is a phone's (under 640px); false until the page is drawn, so a laptop's first paint stays as it is. */
function useNarrowScreen(): boolean {
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    if (typeof matchMedia !== "function") return
    const query = matchMedia("(max-width: 639px)")
    const update = () => setPhone(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  return phone
}

/** Whether this screen is wide enough for edit mode (over 860px); false on the server. */
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (typeof matchMedia !== "function") return
    const query = matchMedia("(min-width: 861px)")
    const update = () => setWide(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  return wide
}

/**
 * Every wrong cell among the changes: the cells a save refused and those the
 * page's `check` finds wrong, in the changed rows. The Save bar counts them
 * and Save stays off while there are any.
 */
export function wrongCells<Row>(
  drafts: Readonly<Record<string, RowDrafts>>,
  rowOf: (id: string) => Row | undefined,
  columns: readonly StandardColumn<Row>[],
  edit: Pick<TableEditing<Row>, "check" | "refused">,
): { id: string; key: string; why: string; refused: boolean }[] {
  const out: { id: string; key: string; why: string; refused: boolean }[] = []
  for (const id of Object.keys(drafts)) {
    const row = rowOf(id)
    if (!row) continue
    const get = getterOf(row, columns, drafts[id])
    for (const column of columns) {
      const invalid = edit.check?.(row, column.key, get) ?? null
      const refused = column.key in drafts[id] ? edit.refused?.[id]?.[column.key] : undefined
      const why = invalid ?? refused ?? null
      if (why) out.push({ id, key: column.key, why, refused: !invalid })
    }
  }
  return out
}

/** The values a row's cells show now, its changes included: for the page's own rules and the Save check. */
export function rowGetter<Row>(row: Row, columns: readonly StandardColumn<Row>[], drafts: RowDrafts | undefined): CellGetter {
  return getterOf(row, columns, drafts)
}

/** The stage a standard table's page fills (data-stage-fill): the toolbar, the Save bar, the filter line and the table, 14px apart. */
export function TableStage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("kit-st-stage", className)} data-stage-fill="">
      {children}
    </div>
  )
}
