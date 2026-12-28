"use client"

import { Popover as BasePopover } from "@base-ui/react/popover"
import { useId, useState } from "react"

import { Icon } from "@/components/icons"
import { tzs } from "@/lib/format"
import { readRange, type Range } from "@/lib/table-board"
import { cn } from "@/lib/utils"

import { Button } from "./button"
import { MonthGrid } from "./calendar"
import "./kit.css"
import { PopFoot, TickRow } from "./list-tools"
import "./list-tools.css"
import "./standard-table.css"

// The standard table's own filters and Change view (spec #794, prototype v10):
// a From–To calendar for a date column, From and To boxes for a number column,
// and the toolbar's Change view. The other columns use the kit's ValuePanel
// (text) and ChipPanel (class and choice).

/**
 * A date column's filter: the column's name, the days picked, and the month
 * grid. The first day pressed is the range's start and end; the second closes
 * the range, in either order. The reset (Any date) and Done at the foot. With
 * `column`, the filter under a standard table's column name: no heading, and
 * Today in Done's place, which picks today and stays open.
 */
export function DateRangePanel({
  label,
  value,
  onChange,
  formatDay,
  min,
  max,
  clearLabel = "Any date",
  doneLabel = "Done",
  onDone,
  column,
  todayLabel = "Today",
}: {
  label: string
  value: Range | null
  onChange: (range: Range | null) => void
  /** How a day is written on the line over the grid, such as "25 Sep". */
  formatDay: (day: string) => string
  min?: string
  max?: string
  clearLabel?: string
  doneLabel?: string
  onDone: () => void
  /** The variant under a column's name; `today`, "YYYY-MM-DD", is the day its Today button picks. */
  column?: { today: string }
  todayLabel?: string
}) {
  // Today brings its month back, so the calendar is drawn again from it.
  const [shownAgain, setShownAgain] = useState(0)
  // After the first day pressed, the next one closes the range.
  const [half, setHalf] = useState(false)
  const range = value ?? { from: "", to: "" }
  const pick = (day: string) => {
    if (!half || !range.from) {
      onChange({ from: day, to: day })
      setHalf(true)
      return
    }
    onChange(day < range.from ? { from: day, to: range.from } : { from: range.from, to: day })
    setHalf(false)
  }
  // An address can leave either end open: "from 1 Dec", "up to 10 Dec".
  const said =
    range.from && range.to ? (
      range.from === range.to ? (
        <b>{formatDay(range.from)}</b>
      ) : (
        <>
          <b>{formatDay(range.from)}</b> to <b>{formatDay(range.to)}</b>
        </>
      )
    ) : range.from ? (
      <>
        from <b>{formatDay(range.from)}</b>
      </>
    ) : range.to ? (
      <>
        up to <b>{formatDay(range.to)}</b>
      </>
    ) : null
  return (
    <div className={column ? "kit-colf" : "kit-rangepanel"} data-pop={column ? "calendar" : undefined}>
      {!column && <p className="kit-fgroup-h kit-range-h">{label}</p>}
      {said && (
        <p className="kit-range-line" aria-live="polite">
          {said}
        </p>
      )}
      <MonthGrid key={shownAgain} value="" range={range} onPick={pick} min={min} max={max} autoFocus />
      <PopFoot
        onReset={() => {
          onChange(null)
          setHalf(false)
        }}
        resetLabel={clearLabel}
        canReset={!!value}
      >
        {column ? (
          <Button
            variant="ghost"
            size="small"
            onClick={() => {
              onChange({ from: column.today, to: column.today })
              setHalf(false)
              setShownAgain((now) => now + 1)
            }}
          >
            {todayLabel}
          </Button>
        ) : (
          <Button variant="ghost" size="small" onClick={onDone}>
            {doneLabel}
          </Button>
        )}
      </PopFoot>
    </div>
  )
}

/**
 * A number column's filter: the column's name (and a hint after a dot, such
 * as "In %."), then From and To boxes in the kit's 44px pills. The list
 * narrows as a box changes; an empty box leaves that end open. With `column`,
 * the filter under a standard table's column name: no heading or hint, and
 * the boxes take whole numbers of up to six figures. With `money` as well, an
 * amount of up to nine figures reads "TZS 3,900,000" as it is typed, and the
 * boxes stand one under the other; the range stays plain digits.
 */
export function NumberRangePanel({
  label,
  hint,
  value,
  onChange,
  placeholders = ["", ""],
  clearLabel,
  doneLabel = "Done",
  onDone,
  canReset,
  words = { from: "From", to: "To", between: "to" },
  column,
  money: inShillings,
}: {
  label: string
  hint?: string
  /** The range on now; null when the column isn't filtered, or an old link's list of values filters it. */
  value: Range | null
  onChange: (range: Range | null) => void
  /** The faint words in the empty boxes, such as the lowest and highest values. */
  placeholders?: readonly [string, string]
  /** What the reset does, such as "Show every score". */
  clearLabel: string
  doneLabel?: string
  onDone: () => void
  /** Whether the reset is on; while the column is filtered at all, an old link's list included. */
  canReset?: boolean
  words?: { from: string; to: string; between: string }
  /** The variant under a column's name. */
  column?: boolean
  /** With `column`: whole shillings. `value` and `placeholders` are plain digits, as `onChange` gives them. */
  money?: boolean
}) {
  const id = useId()
  const money = column && inShillings
  // The boxes keep what is typed. The page may read it back in order, or drop it while an end can't be read
  // (an address does both); a value that only reads the typed text back that way changes neither box.
  const [range, setRange] = useState<Range>(value ?? NO_RANGE)
  const [seen, setSeen] = useState(value)
  if (!sameRange(value, seen)) {
    setSeen(value)
    const typed = orNull(range)
    if (!sameRange(value, typed) && !sameRange(value, typed && readRange(typed))) setRange(value ?? NO_RANGE)
  }
  const set = (end: "from" | "to", text: string) => {
    const next = { ...range, [end]: text.trim() }
    setRange(next)
    onChange(orNull(next))
  }
  const reset = () => {
    setRange(NO_RANGE)
    onChange(null)
  }
  const box = (end: "from" | "to", word: string, placeholder: string) => (
    <label className="kit-nbox">
      <span>{word}</span>
      <input
        type={column ? "text" : "number"}
        inputMode={column ? "numeric" : "decimal"}
        autoComplete="off"
        value={money ? shillings(range[end]) : range[end]}
        placeholder={money ? shillings(placeholder) : placeholder}
        onChange={(event) => {
          if (money) set(end, typeShillings(event.target, (event.nativeEvent as InputEvent).inputType === "deleteContentForward"))
          else set(end, column ? digitsIn(event.target.value).slice(0, 6) : event.target.value)
        }}
        aria-label={`${label}, ${word.toLowerCase()}`}
        aria-describedby={hint && !column ? `${id}-h` : undefined}
      />
    </label>
  )
  return (
    <div className={column ? "kit-colf kit-colf-num" : "kit-numpanel"} data-pop={column ? "framed" : undefined}>
      <section className="kit-fgroup">
        {!column && (
          <p className="kit-fgroup-h" aria-hidden="true">
            {label}
            {hint && (
              <>
                <span className="kit-fgroup-dot">·</span>
                <span className="kit-fgroup-hint" id={`${id}-h`}>
                  {hint}
                </span>
              </>
            )}
          </p>
        )}
        <div className="kit-nrange" data-money={money ? "" : undefined}>
          {box("from", words.from, placeholders[0])}
          {!money && (
            <span className="kit-nrange-to" aria-hidden="true">
              {words.between}
            </span>
          )}
          {box("to", words.to, placeholders[1])}
        </div>
      </section>
      <PopFoot onReset={reset} resetLabel={clearLabel} canReset={(canReset ?? !!value) || orNull(range) !== null}>
        <Button variant="ghost" size="small" onClick={onDone}>
          {doneLabel}
        </Button>
      </PopFoot>
    </div>
  )
}

const digitsIn = (text: string) => text.replace(/\D/g, "")
const shillings = (digits: string) => (digits === "" ? "" : tzs(Number(digits)))

/**
 * What was just typed in a money box, as plain digits. The box is written
 * again as shillings at once, with the caret after the same digit as before:
 * left to React, the new commas would send it to the end. Deleting forwards
 * goes past a comma, so the next press deletes the digit after it.
 */
function typeShillings(input: HTMLInputElement, forwards: boolean): string {
  const typed = digitsIn(input.value)
  const digits = typed.replace(/^0+(?=\d)/, "").slice(0, 9)
  const zeros = typed.length - typed.replace(/^0+(?=\d)/, "").length
  const before = digitsIn(input.value.slice(0, input.selectionStart ?? input.value.length)).length - zeros
  const text = shillings(digits)
  let at = Math.max(0, text.search(/\d/))
  for (let passed = 0; passed < before && at < text.length; at += 1) if (/\d/.test(text[at])) passed += 1
  if (forwards && text[at] === ",") at += 1
  input.value = text
  input.setSelectionRange(at, at)
  return digits
}

const NO_RANGE: Range = { from: "", to: "" }
const orNull = (range: Range): Range | null => (range.from === "" && range.to === "" ? null : range)
const sameRange = (a: Range | null, b: Range | null) => (a === null || b === null ? a === b : a.from === b.from && a.to === b.to)

export type ViewChoice = { key: string; label: string; always?: boolean }

/**
 * The toolbar's Change view (prototype v10): the Select's 44px pill, Lavender
 * Whisper with the indigo line while the view isn't the default, opening
 * "Show these columns" with a tick box a column. Show all columns comes first,
 * with a dash while some are hidden; pressed when every column shows, it hides
 * all but the always-shown ones, which are faded with "Always shown". The
 * reset (Default view) and Done at the foot. The page keeps the view in the
 * table's cookie (useRememberedView).
 */
export function ChangeView({
  columns,
  hidden,
  onToggle,
  onToggleAll,
  onReset,
  isDefault,
  label = "Change view",
  title = "Show these columns",
  allLabel = "Show all columns",
  alwaysLabel = "Always shown",
  resetLabel = "Default view",
  doneLabel = "Done",
  className,
}: {
  columns: readonly ViewChoice[]
  hidden: ReadonlySet<string>
  /** Shows or hides a column. */
  onToggle: (key: string, show: boolean) => void
  /** Shows every column, or hides every one that can be hidden. */
  onToggleAll: (show: boolean) => void
  /** Puts everything back: the columns shown, their order, their widths and the rows' height. */
  onReset: () => void
  isDefault: boolean
  label?: string
  title?: string
  allLabel?: string
  alwaysLabel?: string
  resetLabel?: string
  doneLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const optional = columns.filter((column) => !column.always)
  const on = optional.filter((column) => !hidden.has(column.key)).length
  return (
    <BasePopover.Root open={open} onOpenChange={setOpen} modal="trap-focus">
      <BasePopover.Trigger
        render={
          <button type="button" className={cn("kit-field kit-sel kit-viewpick", className)} data-on={isDefault ? undefined : ""}>
            <span className="kit-sel-v">{label}</span>
            <Icon name="down" size={16} className="kit-sel-chev" />
          </button>
        }
      />
      <BasePopover.Portal>
        <BasePopover.Positioner side="bottom" align="start" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
          <BasePopover.Popup aria-labelledby={titleId} className="kit-pop kit-viewpop" data-pop="rows">
            <p className="kit-fgroups-t" id={titleId}>
              {title}
            </p>
            <div className="kit-viewlist" role="group" aria-labelledby={titleId}>
              <TickRow strong checked={on === optional.length ? true : on > 0 ? "mixed" : false} onClick={() => onToggleAll(on < optional.length)}>
                {allLabel}
              </TickRow>
              {columns.map((column) => {
                const shown = column.always || !hidden.has(column.key)
                return (
                  <TickRow key={column.key} checked={shown} always={column.always} note={column.always ? alwaysLabel : undefined} onClick={() => onToggle(column.key, !shown)}>
                    {column.label}
                  </TickRow>
                )
              })}
            </div>
            <PopFoot onReset={onReset} resetLabel={resetLabel} canReset={!isDefault}>
              <Button variant="ghost" size="small" onClick={() => setOpen(false)}>
                {doneLabel}
              </Button>
            </PopFoot>
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  )
}
