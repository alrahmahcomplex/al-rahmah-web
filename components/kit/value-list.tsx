"use client"

import { useId, useMemo, useState, type ReactNode } from "react"

import { Icon } from "@/components/icons"

import { Button } from "./button"
import { PopFoot, SearchField, TickRow } from "./list-tools"
import "./value-list.css"

// The tick-box value list (#666 decision 24, prototype B1nQxzuAU68nMuy94osFze
// v8, Design system): a column's filter for any column whose values don't
// repeat enough for chips. Every value once, sorted, a tick box before each,
// Select all first, and a search box on top once there are more than 8.

/** More values than this and the list gets its search box. */
export const VALUE_LIST_SEARCH_FROM = 9

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" })

/** Each value once, in order: numbers by size, words A to Z, case and accents aside. */
export function distinctValues(values: readonly string[], order: (a: string, b: string) => number = collator.compare): string[] {
  return [...new Set(values)].sort(order)
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/**
 * The values a search keeps: those whose words hold the typed letters, in any
 * case. Typed figures alone (a mobile number, part of a code) also match
 * across spaces and signs, exactly as typed; a number typed from 0 also
 * matches with Tanzania's 255 in its place, and one typed from 255 with 0,
 * so "0712 345" finds "+255 712 345 678" and "+255 712" finds "0712 345 678".
 */
export function matchValues(values: readonly string[], query: string, text: (value: string) => string = (v) => v): string[] {
  const q = fold(query.trim())
  if (!q) return [...values]
  const typed = /\p{L}/u.test(q) ? "" : q.replace(/\D/g, "")
  const figures =
    typed === ""
      ? []
      : typed.length >= 4 && typed.startsWith("0")
        ? [typed, `255${typed.slice(1)}`]
        : typed.length >= 6 && typed.startsWith("255")
          ? [typed, `0${typed.slice(3)}`]
          : [typed]
  return values.filter((v) => {
    const t = text(v)
    const digits = t.replace(/\D/g, "")
    return fold(t).includes(q) || figures.some((f) => digits.includes(f))
  })
}

/** Whether a value shows: `null` shows every value. */
export const valueShown = (picked: readonly string[] | null, value: string) => picked === null || picked.includes(value)

/** The picks after a change, back to `null` once every value shows again. */
function settle(all: readonly string[], picked: readonly string[]): string[] | null {
  if (all.every((v) => picked.includes(v))) return null
  return all.filter((v) => picked.includes(v))
}

/** One value ticked or cleared. */
export function toggleValue(all: readonly string[], picked: readonly string[] | null, value: string): string[] | null {
  const now = picked ?? all
  return settle(all, now.includes(value) ? now.filter((v) => v !== value) : [...now, value])
}

/** Select all: ticks every value on show, or clears them when all of them are ticked already. */
export function toggleAll(all: readonly string[], picked: readonly string[] | null, shown: readonly string[]): string[] | null {
  const now = picked ?? all
  const on = shown.every((v) => now.includes(v))
  return settle(all, on ? now.filter((v) => !shown.includes(v)) : [...now, ...shown.filter((v) => !now.includes(v))])
}

export type ValueListProps = {
  /** The column's name, such as "Agent": it names the list and its search box for a screen reader. */
  label: string
  /** Every value in the column, repeats and all; the list shows each once, sorted. */
  values: readonly string[]
  /** The values that show; `null` (the default state) shows them all. */
  value: readonly string[] | null
  onChange: (value: string[] | null) => void
  /** How a value is drawn, such as an amount in TZS or a code in monospace. */
  show?: (value: string) => ReactNode
  /** The words a search matches, when they differ from the value. */
  text?: (value: string) => string
  /** The order, when not numbers by size and words A to Z, such as classes. */
  order?: (a: string, b: string) => number
  heading?: string
  selectAllLabel?: string
  selectShownLabel?: string
  searchLabel?: string
  noMatch?: string
}

function Row({ checked, onClick, children, all }: { checked: boolean | "mixed"; onClick: () => void; children: ReactNode; all?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} className="kit-vrow" data-all={all ? "" : undefined} onClick={onClick}>
      <i className="kit-vbox" aria-hidden="true">
        {checked === "mixed" ? <i className="kit-vdash" /> : <Icon name="check" size={16} />}
      </i>
      <span>{children}</span>
    </button>
  )
}

/**
 * The list itself: its heading, the search box past 8 values, Select all and
 * a row a value. 32px rows that scroll inside the popup. With a search typed,
 * Select all ticks or clears only the values on show.
 */
export function ValueList({
  label,
  values,
  value,
  onChange,
  show = (v) => v,
  text,
  order,
  heading = "Show",
  selectAllLabel = "Select all",
  selectShownLabel = "Select all shown",
  searchLabel = `Search the ${label} list`,
  noMatch = "Nothing matches.",
}: ValueListProps) {
  const [query, setQuery] = useState("")
  const headId = useId()
  const all = useMemo(() => distinctValues(values, order), [values, order])
  const searchable = all.length >= VALUE_LIST_SEARCH_FROM
  const shown = searchable ? matchValues(all, query, text) : all
  const ticked = shown.filter((v) => valueShown(value, v)).length
  const allChecked = ticked === 0 ? false : ticked === shown.length ? true : "mixed"
  return (
    <section className="kit-vlist-wrap" aria-labelledby={headId}>
      <p className="kit-vlist-h" id={headId}>
        {heading}
      </p>
      {searchable && (
        <div className="kit-vsearch">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label={searchLabel}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      )}
      <div className="kit-vlist" role="group" aria-label={`${label} values`}>
        {shown.length === 0 ? (
          <p className="kit-vnone">{noMatch}</p>
        ) : (
          <>
            <Row all checked={allChecked} onClick={() => onChange(toggleAll(all, value, shown))}>
              {query.trim() && searchable ? selectShownLabel : selectAllLabel}
            </Row>
            {shown.map((v) => (
              <Row key={v} checked={valueShown(value, v)} onClick={() => onChange(toggleValue(all, value, v))}>
                {show(v)}
              </Row>
            ))}
          </>
        )}
      </div>
    </section>
  )
}

/**
 * A column's filter as the tick-box value list, with the reset (every value
 * shows again) and Done at its foot: the body of a ColumnHeader's `filter`.
 * The popup takes the list's size, never taller than the screen, and the
 * list scrolls between the search box and the foot.
 */
export function ValuePanel({
  clearLabel,
  doneLabel = "Done",
  onDone,
  onReset,
  canReset,
  ...list
}: ValueListProps & {
  /** What the reset does, such as "Show every agent". */
  clearLabel: string
  doneLabel?: string
  onDone: () => void
  /** The reset, when it clears more than the list on show (every value showing gives `onChange(null)`). */
  onReset?: () => void
  /** Whether the reset is on; while the list shows a pick when left out. */
  canReset?: boolean
}) {
  return (
    <div className="kit-vpanel">
      <ValueList {...list} />
      <PopFoot onReset={onReset ?? (() => list.onChange(null))} resetLabel={clearLabel} canReset={canReset ?? list.value !== null}>
        <Button variant="ghost" size="small" onClick={onDone}>
          {doneLabel}
        </Button>
      </PopFoot>
    </div>
  )
}

/** What a cell with no value shows when its column has no words for it. */
const DASH = "–"

/** The row for no value: the cell's own words in quiet grey; a screen reader hears "None" for the dash. */
const NoValue = ({ words }: { words: string }) =>
  words === DASH ? (
    <span className="kit-st-none">
      <span aria-hidden="true">{DASH}</span>
      <span className="sr-only">None</span>
    </span>
  ) : (
    <span className="kit-st-none">{words}</span>
  )

/**
 * The filter under a standard table's text column (#811): the same list with
 * no heading, its search box always there, and Select all while nothing is
 * searched for. Rows with no value ("") come first, under the words their
 * cells show. The card keeps 16px round its parts, and only the rows scroll.
 */
export function ColumnValuePanel({
  label,
  values,
  value,
  onChange,
  clearLabel,
  doneLabel = "Done",
  onDone,
  onReset,
  canReset,
  selectAllLabel = "Select all",
  placeholder = "Search this list",
  noneLabel = DASH,
  searchLabel = `Search the ${label} list`,
  noMatch = (query) => `Nothing in this list matches “${query}”.`,
}: Pick<ValueListProps, "label" | "values" | "value" | "onChange" | "selectAllLabel" | "searchLabel"> & {
  clearLabel: string
  doneLabel?: string
  onDone: () => void
  onReset: () => void
  canReset: boolean
  placeholder?: string
  /** What a cell with no value says, such as "No mobile": the same words name its row, and the search finds them. */
  noneLabel?: string
  noMatch?: (query: string) => string
}) {
  const [query, setQuery] = useState("")
  const all = useMemo(() => distinctValues(values), [values])
  // A typed hyphen finds the dash.
  const noneText = noneLabel === DASH ? `${DASH} -` : noneLabel
  const shown = matchValues(all, query, (v) => v || noneText)
  const ticked = all.filter((v) => valueShown(value, v)).length
  return (
    <div className="kit-colf kit-colf-list" data-pop="framed">
      <SearchField value={query} onChange={setQuery} label={searchLabel} placeholder={placeholder} />
      <div className="kit-colf-rows" role="group" aria-label={`${label} values`}>
        {!query.trim() && all.length > 0 && (
          <TickRow strong checked={ticked === 0 ? false : ticked === all.length ? true : "mixed"} onClick={() => onChange(toggleAll(all, value, all))}>
            {selectAllLabel}
          </TickRow>
        )}
        {shown.map((v) => (
          <TickRow key={v} checked={valueShown(value, v)} onClick={() => onChange(toggleValue(all, value, v))}>
            {v || <NoValue words={noneLabel} />}
          </TickRow>
        ))}
        {shown.length === 0 && <p className="kit-colf-none">{query.trim() ? noMatch(query.trim()) : "Nothing matches."}</p>}
      </div>
      <PopFoot onReset={onReset} resetLabel={clearLabel} canReset={canReset}>
        <Button variant="ghost" size="small" onClick={onDone}>
          {doneLabel}
        </Button>
      </PopFoot>
    </div>
  )
}
