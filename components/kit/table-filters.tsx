"use client"

import { Popover as BasePopover } from "@base-ui/react/popover"
import { useId, useState } from "react"

import { Icon } from "@/components/icons"
import { readRange, type Range } from "@/lib/table-board"
import { cn } from "@/lib/utils"

import { Button } from "./button"
import { MonthGrid } from "./calendar"
import "./kit.css"
import { PopFoot } from "./list-tools"
import "./list-tools.css"
import "./standard-table.css"
import "./value-list.css"

// The standard table's own filters and Change view (spec #794, prototype v10):
// a From–To calendar for a date column, From and To boxes for a number column,
// and the toolbar's Change view. The other columns use the kit's ValuePanel
// (text) and ChipPanel (class and choice).

/**
 * A date column's filter: the column's name, the days picked, and the month
 * grid. The first day pressed is the range's start and end; the second closes
 * the range, in either order. The reset (Any date) and Done at the foot.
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
}) {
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
    <div className="kit-rangepanel">
      <p className="kit-fgroup-h kit-range-h">{label}</p>
      {said && (
        <p className="kit-range-line" aria-live="polite">
          {said}
        </p>
      )}
      <MonthGrid value="" range={range} onPick={pick} min={min} max={max} autoFocus />
      <PopFoot
        onReset={() => {
          onChange(null)
          setHalf(false)
        }}
        resetLabel={clearLabel}
        canReset={!!value}
      >
        <Button variant="ghost" size="small" onClick={onDone}>
          {doneLabel}
        </Button>
      </PopFoot>
    </div>
  )
}

/**
 * A number column's filter: the column's name (and a hint after a dot, such
 * as "In %."), then From and To boxes in the kit's 44px pills. The list
 * narrows as a box changes; an empty box leaves that end open.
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
}) {
  const id = useId()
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
        type="number"
        inputMode="decimal"
        value={range[end]}
        placeholder={placeholder}
        onChange={(event) => set(end, event.target.value)}
        aria-label={`${label}, ${word.toLowerCase()}`}
        aria-describedby={hint ? `${id}-h` : undefined}
      />
    </label>
  )
  return (
    <div className="kit-numpanel">
      <section className="kit-fgroup">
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
        <div className="kit-nrange">
          {box("from", words.from, placeholders[0])}
          <span className="kit-nrange-to" aria-hidden="true">
            {words.between}
          </span>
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

const NO_RANGE: Range = { from: "", to: "" }
const orNull = (range: Range): Range | null => (range.from === "" && range.to === "" ? null : range)
const sameRange = (a: Range | null, b: Range | null) => (a === null || b === null ? a === b : a.from === b.from && a.to === b.to)

export type ViewChoice = { key: string; label: string; always?: boolean }

/**
 * The toolbar's Change view (prototype v10): the Select's 44px pill, Lavender
 * Whisper with the indigo line while the view isn't the default, opening
 * "Show these columns" with a tick box a column. An always-shown column is
 * faded with "Always shown". The reset (Default view) and Done at the foot.
 * The page keeps the view in the table's cookie (useRememberedView).
 */
export function ChangeView({
  columns,
  hidden,
  onToggle,
  onReset,
  isDefault,
  label = "Change view",
  title = "Show these columns",
  alwaysLabel = "Always shown",
  resetLabel = "Default view",
  doneLabel = "Done",
  className,
}: {
  columns: readonly ViewChoice[]
  hidden: ReadonlySet<string>
  /** Shows or hides a column. */
  onToggle: (key: string, show: boolean) => void
  onReset: () => void
  isDefault: boolean
  label?: string
  title?: string
  alwaysLabel?: string
  resetLabel?: string
  doneLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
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
          <BasePopover.Popup aria-labelledby={titleId} className="kit-pop kit-viewpop">
            <p className="kit-fgroups-t" id={titleId}>
              {title}
            </p>
            <div className="kit-viewlist" role="group" aria-labelledby={titleId}>
              {columns.map((column) => {
                const shown = column.always || !hidden.has(column.key)
                return (
                  <button
                    key={column.key}
                    type="button"
                    role="checkbox"
                    aria-checked={shown}
                    aria-disabled={column.always ? true : undefined}
                    className="kit-vrow kit-viewrow"
                    data-always={column.always ? "" : undefined}
                    onClick={() => !column.always && onToggle(column.key, !shown)}
                  >
                    <i className="kit-vbox" aria-hidden="true">
                      <Icon name="check" size={16} />
                    </i>
                    <span>{column.label}</span>
                    {column.always && <small>{alwaysLabel}</small>}
                  </button>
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
