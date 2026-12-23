"use client"

import { Popover as BasePopover } from "@base-ui/react/popover"
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./agents-parts.css"
import { Button, RoundButton, TextLink } from "./button"
import { MonthGrid } from "./calendar"
import "./kit.css"
import "./list-tools.css"
import "./pop-spacing.css"
import { ROWS_CHOICES, type RowsPerPage } from "./rows"
import { Select } from "./select"

// The tools of a long list (Interviews revamp, prototype 1MpUKuX27V6pc1CS1z1URz
// v5): a search box that narrows the list on every letter, the letters it
// matched, a day to show, a column heading that sorts and filters, a Filter
// button with groups, and the count with page numbers under the list.
// Reworked in prototype XmeNSdGyrZk4HWkgc7nJnW v11: small select chips, a
// chip picker, the reset button in every popover's foot, and tools that stay
// at the top of the stage.

/**
 * The compact field with the search icon and a round Clear button that shows
 * once something is typed. Escape clears it too. The list changes on every
 * letter, so there is no Search button.
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  clearLabel = "Clear the search",
  id,
  className,
}: {
  value: string
  onChange: (value: string) => void
  /** The field's name for a screen reader, saying what it searches. */
  label: string
  placeholder?: string
  clearLabel?: string
  id?: string
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div role="search" className={cn("kit-search", className)}>
      <Icon name="search" />
      <input
        ref={input}
        id={id}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || value === "") return
          event.preventDefault()
          event.stopPropagation()
          onChange("")
        }}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        data-size="compact"
        data-align="start"
        className="kit-field"
      />
      {value !== "" && (
        <button
          type="button"
          className="kit-search-x"
          aria-label={clearLabel}
          data-icon-host=""
          onClick={() => {
            onChange("")
            input.current?.focus()
          }}
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  )
}

/**
 * A list's tools (search, choices, the filter line) that stay at the top of
 * the stage once the page title scrolls away (prototype XmeNSdGyrZk4HWkgc7nJnW
 * v9). It tells its parent its height (--kit-tools-h), so a sticky Table
 * below keeps its headings just under it.
 */
export function StickyTools({ children, className }: { children: ReactNode; className?: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const el = bar.current
    const scroller = el?.closest<HTMLElement>("[data-stage-scroll]")
    if (!el || !scroller) return
    const stageBox = () => (scroller.parentElement ?? scroller).getBoundingClientRect()
    const measure = () => {
      el.parentElement?.style.setProperty("--kit-tools-h", `${el.offsetHeight}px`)
      const stage = stageBox()
      el.style.setProperty("--kit-stage-w", `${stage.width}px`)
      el.style.setProperty("--kit-stage-h", `${stage.height}px`)
      const box = el.getBoundingClientRect()
      el.style.setProperty("--kit-stage-x", `${box.left - stage.left}px`)
      // The room between the tools and the stage's right edge: a folded FoldingButton takes only what it covers.
      el.style.setProperty("--kit-stage-r", `${stage.right - box.right}px`)
    }
    const check = () => {
      // The wash behind the tools is always there; this keeps it lined up with the stage's as the tools move up to their place.
      el.style.setProperty("--kit-stage-y", `${Math.max(0, el.getBoundingClientRect().top - stageBox().top)}px`)
      setStuck(scroller.scrollTop > 0 && el.getBoundingClientRect().top <= scroller.getBoundingClientRect().top + 0.5)
    }
    measure()
    check()
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => (measure(), check()))
    watch?.observe(el)
    watch?.observe(scroller)
    scroller.addEventListener("scroll", check, { passive: true })
    return () => {
      watch?.disconnect()
      scroller.removeEventListener("scroll", check)
    }
  }, [])
  return (
    <div ref={bar} className={cn("kit-stick", className)} data-stuck={stuck ? "" : undefined}>
      {children}
    </div>
  )
}

/** Text with the stretches a search matched marked in light orange. `marks` are [start, end) offsets. */
export function Highlight({ text, marks }: { text: string; marks: readonly (readonly [number, number])[] }) {
  if (marks.length === 0) return <>{text}</>
  const parts: ReactNode[] = []
  let at = 0
  for (const [start, end] of [...marks].sort((a, b) => a[0] - b[0])) {
    if (start < at || end <= start) continue
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <mark key={start} className="kit-hit">
        {text.slice(start, end)}
      </mark>,
    )
    at = end
  }
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}

/**
 * A day to show, or any day: the Select's 44px pill with the calendar icon,
 * opening the kit's month calendar with Any date and Today at its foot. A
 * picked day turns the pill Lavender Whisper with the indigo line, like a
 * filter that is on. On a phone (860px and under) it is a 40px round button
 * with the calendar alone, like Filter, and a picked day shows only the orange
 * dot (prototype XmeNSdGyrZk4HWkgc7nJnW v14); its name still says the day.
 */
export function DateChoice({
  value,
  onChange,
  label,
  formatDay,
  today,
  anyLabel = "Any date",
  todayLabel = "Today",
  max,
  className,
}: {
  /** "YYYY-MM-DD", or "" for any day. */
  value: string
  onChange: (value: string) => void
  /** What the day is, such as "Registered on"; the button reads "Registered on: any date". */
  label: string
  /** How the picked day is written on the pill. */
  formatDay: (day: string) => string
  /** Today, "YYYY-MM-DD", for the Today button. */
  today: string
  anyLabel?: string
  todayLabel?: string
  /** The last day the calendar offers, "YYYY-MM-DD", such as today for a log of what happened. */
  max?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const pick = (day: string) => {
    onChange(day)
    setOpen(false)
  }
  return (
    <BasePopover.Root open={open} onOpenChange={setOpen} modal="trap-focus">
      <BasePopover.Trigger
        render={
          <button
            type="button"
            className={cn("kit-field kit-datec", className)}
            data-on={value ? "" : undefined}
            data-icon-host=""
            aria-label={`${label}: ${value ? formatDay(value) : anyLabel.toLowerCase()}`}
          >
            <Icon name="calendar" size={17} className="kit-datec-ic" />
            <span className="kit-datec-v" data-empty={value ? undefined : ""}>
              {value ? formatDay(value) : anyLabel}
            </span>
            <Icon name="down" size={16} className="kit-sel-chev" />
            {/* On a phone the pill is a round calendar button; a picked day shows as this dot (v14). */}
            {value && <i className="kit-filter-pip kit-datec-pip" aria-hidden="true" />}
          </button>
        }
      />
      <BasePopover.Portal>
        <BasePopover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
          <BasePopover.Popup aria-label={label} className="kit-pop kit-datec-pop">
            <DatePanel value={value} onPick={pick} today={today} anyLabel={anyLabel} todayLabel={todayLabel} max={max} />
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  )
}

/**
 * A line at the top of a column's filter, above its list (#508 gap 2): the
 * words on the left in 14px Ink Soft, a figure in them in 600 Ink, a
 * TextLink on the right, and a Lavender Mist line under it. Used on one
 * screen: the standard discount with Change above Marketing Agents'
 * Discount column filter.
 */
export function PopHead({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <p className="kit-pop-head">
      <span>{children}</span>
      {action}
    </p>
  )
}

/**
 * A popover's foot (prototype XmeNSdGyrZk4HWkgc7nJnW v3): the forms' round
 * reset button on the left, faded until there is something to clear, then
 * the right-hand button, Done or Today. The reset names itself for a screen
 * reader and on hover, since it shows only its icon.
 */
export function PopFoot({
  onReset,
  resetLabel,
  canReset,
  children,
}: {
  onReset: () => void
  /** What the reset does, such as "Clear filters" or "Any date". */
  resetLabel: string
  /** False fades the reset: nothing is picked. */
  canReset: boolean
  /** The right-hand button. */
  children: ReactNode
}) {
  return (
    <div className="kit-pop-foot">
      <RoundButton icon="reset" size={40} label={resetLabel} disabled={!canReset} onClick={onReset} />
      {children}
    </div>
  )
}

/** The month calendar with the reset (Any date) and Today under it: the body of a DateChoice, or of a date column's filter. */
export function DatePanel({
  value,
  onPick,
  today,
  anyLabel = "Any date",
  todayLabel = "Today",
  max,
}: {
  value: string
  /** The picked day, or "" for Any date. */
  onPick: (day: string) => void
  today: string
  anyLabel?: string
  todayLabel?: string
  /** The last day offered, "YYYY-MM-DD"; later days are greyed out. */
  max?: string
}) {
  return (
    <>
      <MonthGrid value={value} onPick={onPick} max={max} autoFocus />
      <PopFoot onReset={() => onPick("")} resetLabel={anyLabel} canReset={value !== ""}>
        <Button variant="ghost" size="small" onClick={() => onPick(today)}>
          {todayLabel}
        </Button>
      </PopFoot>
    </>
  )
}

export type FilterChoice = { value: string; label: string; count?: number }

type ChoicesBase = {
  /** Names the group for a screen reader, such as "Class". */
  label: string
  options: readonly FilterChoice[]
  /** The first row or chip, which clears the group, such as "All" or "All classes". */
  allLabel?: string
  /**
   * Rows (with counts), wrapping pill chips, or a grid of small select chips
   * three across (prototype XmeNSdGyrZk4HWkgc7nJnW): no counts, the indigo
   * fill alone shows a pick.
   */
  look?: "rows" | "chips" | "grid"
  /** In a grid, how many chips from the start (All included) sit two across, for longer words. */
  wideFirst?: number
  /** No All chip or row: the reset clears instead (the standard table's chips, prototype v10). */
  noAll?: boolean
  /** In a grid, every chip two across: four or fewer choices with longer words. */
  half?: boolean
}

/** The longest choice that still fits two small select chips across; a longer one takes the whole row ("Declined and Inactive"). */
const TWO_ACROSS_LETTERS = 16

/**
 * A tick-box row in a popover's list: a column in Change view, a value in a
 * text column's filter, or the row that ticks them all (`strong`), with a
 * dash while some of them are ticked. `note` is the quiet word at its end.
 */
export function TickRow({
  checked,
  onClick,
  note,
  strong,
  always,
  children,
}: {
  checked: boolean | "mixed"
  onClick: () => void
  note?: string
  strong?: boolean
  /** Ticked for good, and faded: a column that is always shown. */
  always?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-disabled={always ? true : undefined}
      className="kit-filter-opt"
      data-box=""
      data-strong={strong ? "" : undefined}
      data-always={always ? "" : undefined}
      onClick={always ? undefined : onClick}
    >
      <i className="kit-fbox" aria-hidden="true">
        {checked === "mixed" ? <i className="kit-fdash" /> : <Icon name="check" size={16} />}
      </i>
      <span>{children}</span>
      <small>{note ?? ""}</small>
      <i aria-hidden="true" />
    </button>
  )
}

/**
 * One filter's choices, as rows with their counts, as chips, or as a grid of
 * small select chips. A one-choice
 * group (`many` left out) keeps one value, "" for all; a `many` group keeps
 * any number, [] for all, each row with a tick box or each chip pressed; with
 * `one` too, its list holds one value at a time and its rows have no box.
 */
export function FilterChoices(
  props: ChoicesBase &
    (
      | { many?: false; one?: false; value: string; onChange: (value: string) => void }
      | {
          many: true
          /** The list holds one value at a time, as a choice between two does: a pick takes the place of the last. */
          one?: boolean
          value: readonly string[]
          onChange: (value: string[]) => void
        }
    ),
) {
  const { label, options, allLabel = "All", look = "rows", noAll = false, half = false } = props
  const chosen = (value: string) => (props.many ? props.value.includes(value) : props.value === value)
  const none = props.many ? props.value.length === 0 : props.value === ""
  // All is a choice apart, so "" can be a choice of its own too, such as "No result yet".
  type Item = FilterChoice & { all?: true }
  const pressed = (option: Item) => (option.all ? none : chosen(option.value))
  const choose = ({ value, all }: Item) => {
    if (!props.many) return props.onChange(value)
    if (all) return props.onChange([])
    if (props.one) return props.onChange([value])
    props.onChange(props.value.includes(value) ? props.value.filter((v) => v !== value) : [...props.value, value])
  }
  const items: Item[] = noAll ? [...options] : [{ value: "", label: allLabel, all: true }, ...options]
  const keyOf = (option: Item) => (option.all ? "all" : `=${option.value}`)

  if (look === "grid") {
    const wide = props.wideFirst ?? 0
    return (
      <div role="group" aria-label={label} className="kit-sgrid">
        {items.map((option, i) => (
          <button
            key={keyOf(option)}
            type="button"
            className="kit-schip"
            data-wide={half || i < wide ? "" : undefined}
            data-full={option.label.length > TWO_ACROSS_LETTERS ? "" : undefined}
            aria-pressed={pressed(option)}
            onClick={() => choose(option)}
          >
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    )
  }
  if (look === "chips") {
    return (
      <div role="group" aria-label={label} className="kit-fchips">
        {items.map((option) => (
          <button key={keyOf(option)} type="button" className="kit-chipb" aria-pressed={pressed(option)} onClick={() => choose(option)}>
            {option.label}
          </button>
        ))}
      </div>
    )
  }
  return (
    <div role="group" aria-label={label} className="kit-fchoices">
      {items.map((option) => {
        const on = pressed(option)
        const box = props.many && !props.one && !option.all
        return (
          <button key={keyOf(option)} type="button" className="kit-filter-opt" data-box={box ? "" : undefined} aria-pressed={on} onClick={() => choose(option)}>
            {box && (
              <i className="kit-fbox" aria-hidden="true">
                <Icon name="check" size={16} />
              </i>
            )}
            <span>{option.label}</span>
            <small>{option.count ?? ""}</small>
            {box ? <i aria-hidden="true" /> : on ? <Icon name="check" size={18} /> : <i aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}

export type FilterGroup = ChoicesBase & {
  key: string
  /** A faint italic line after the group's name, such as "You can select multiple classes." */
  hint?: string
} & (
    | { many?: false; one?: false; value: string; onChange: (value: string) => void }
    | { many: true; one?: boolean; value: readonly string[]; onChange: (value: string[]) => void }
  )

const groupOn = (group: { many?: boolean; value: string | readonly string[] }) => group.value.length > 0

/** A group's name, with its hint after a dot on the same line. */
function GroupHead({ label, hint }: { label: string; hint?: string }) {
  return (
    <p className="kit-fgroup-h" aria-hidden="true">
      {label}
      {hint && (
        <>
          <span className="kit-fgroup-dot">·</span>
          <span className="kit-fgroup-hint">{hint}</span>
        </>
      )}
    </p>
  )
}

/**
 * The 40px Filter button with the orange dot while any filter is on, opening
 * a title (such as "Filter interviews by") and the filter's groups, each
 * under its name, with the reset button and Done at the foot. A choice
 * applies at once; the menu stays open, and where it was scrolled to, for the
 * next one. The reset clears its groups and goes back to the top.
 */
export function FilterGroupsMenu({
  label = "Filter",
  title,
  groups,
  onClear,
  clearLabel = "Clear filters",
  doneLabel = "Done",
  className,
}: {
  label?: string
  /** The menu's heading: "Filter", what the page lists, "by". */
  title?: string
  groups: readonly FilterGroup[]
  /** Clears the groups in this menu. */
  onClear: () => void
  clearLabel?: string
  doneLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const on = groups.filter(groupOn)
  return (
    <span className={cn("kit-filter-wrap", className)}>
      <BasePopover.Root open={open} onOpenChange={setOpen} modal="trap-focus">
        <BasePopover.Trigger
          render={<RoundButton icon="filter" size={40} on={on.length > 0} label={on.length ? `${label}: ${on.map((g) => g.label).join(", ")} on` : label} />}
        />
        {on.length > 0 && <i className="kit-filter-pip" aria-hidden="true" />}
        <BasePopover.Portal>
          <BasePopover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
            <BasePopover.Popup aria-label={title ?? label} className="kit-pop kit-fgroups" data-pop="framed">
              {title && (
                <p className="kit-fgroups-t" aria-hidden="true">
                  {title}
                </p>
              )}
              <div ref={body} className="kit-fgroups-body">
                {groups.map(({ key, hint, ...group }) => (
                  <section key={key} className="kit-fgroup">
                    <GroupHead label={group.label} hint={hint} />
                    <FilterChoices {...group} />
                  </section>
                ))}
              </div>
              <PopFoot
                onReset={() => {
                  onClear()
                  if (body.current) body.current.scrollTop = 0
                }}
                resetLabel={clearLabel}
                canReset={on.length > 0}
              >
                <Button variant="ghost" size="small" onClick={() => setOpen(false)}>
                  {doneLabel}
                </Button>
              </PopFoot>
            </BasePopover.Popup>
          </BasePopover.Positioner>
        </BasePopover.Portal>
      </BasePopover.Root>
    </span>
  )
}

type ChipPanelProps = {
  /** The group's name, such as "Class". */
  label: string
  /** A faint italic line after the name, such as "You can select multiple classes." */
  hint?: string
  options: readonly FilterChoice[]
  value: readonly string[]
  onChange: (value: string[]) => void
  allLabel?: string
  /** No All chip: the reset clears. */
  noAll?: boolean
  /** Every chip two across. */
  half?: boolean
  /** What the reset does, such as "Show every class". */
  clearLabel: string
  doneLabel?: string
  /** The filter under a column's name: no heading, the hint alone over the chips. */
  column?: boolean
}

/**
 * One many-choice group as small select chips three across, with the reset
 * and Done under it: the body of a ChipPicker, or of a column's filter. With
 * `column`, the standard table's class filter: no heading, the hint alone.
 */
export function ChipPanel({
  label,
  hint,
  options,
  value,
  onChange,
  allLabel = "All",
  noAll,
  half,
  clearLabel,
  doneLabel = "Done",
  onDone,
  column,
}: ChipPanelProps & { onDone: () => void }) {
  return (
    <div className={column ? "kit-colf kit-colf-chips" : "kit-chippanel"} data-pop={column ? "framed" : undefined}>
      <section className="kit-fgroup">
        {column ? (
          hint && (
            <p className="kit-fgroup-h" aria-hidden="true">
              <span className="kit-fgroup-hint">{hint}</span>
            </p>
          )
        ) : (
          <GroupHead label={label} hint={hint} />
        )}
        <FilterChoices label={label} many look="grid" allLabel={allLabel} noAll={noAll} half={half} options={options} value={value} onChange={onChange} />
      </section>
      <PopFoot onReset={() => onChange([])} resetLabel={clearLabel} canReset={value.length > 0}>
        <Button variant="ghost" size="small" onClick={onDone}>
          {doneLabel}
        </Button>
      </PopFoot>
    </div>
  )
}

/**
 * A many-choice filter in a list's toolbar (prototype XmeNSdGyrZk4HWkgc7nJnW
 * v6): the Select's 44px pill, its name on the left and what is picked by
 * the arrow (All, the one choice, or a count), opening a ChipPanel. A pick
 * turns the pill Lavender Whisper with the indigo line, like the date choice.
 * On a phone the name and the value sit close together, and once something is
 * picked the pill shows the value alone (v14).
 */
export function ChipPicker({
  summary,
  grow,
  className,
  ...panel
}: ChipPanelProps & {
  /** What the pill says is picked, such as "3 classes"; the All label when nothing is. */
  summary: (value: readonly string[]) => string
  /** On a phone, takes the room the toolbar's other tools leave in their row, so it keeps one size whatever is picked. */
  grow?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const said = panel.value.length ? summary(panel.value) : (panel.allLabel ?? "All")
  const picks = panel.value.join(", ")
  // The name holds the words on the pill, in their order (WCAG 2.5.3), then lists the picks when the pill only counts them.
  const named = !panel.value.length ? said.toLowerCase() : said === picks ? said : `${said}: ${picks}`
  return (
    <BasePopover.Root open={open} onOpenChange={setOpen} modal="trap-focus">
      <BasePopover.Trigger
        render={
          <button
            type="button"
            className={cn("kit-field kit-sel kit-chippick", className)}
            data-on={panel.value.length ? "" : undefined}
            data-grow={grow ? "" : undefined}
            aria-label={`${panel.label}: ${named}`}
          >
            {/* The space draws nothing in the pill's flex row; it keeps the two words apart for a tool that reads the text. */}
            <span className="kit-sel-pre">{panel.label}</span>{" "}
            <span className="kit-sel-v">{said}</span>
            <Icon name="down" size={16} className="kit-sel-chev" />
          </button>
        }
      />
      <BasePopover.Portal>
        <BasePopover.Positioner side="bottom" align="start" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
          <BasePopover.Popup aria-label={panel.label} className="kit-pop kit-chippick-pop">
            <ChipPanel {...panel} onDone={() => setOpen(false)} />
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  )
}

/**
 * A column's filter as rows (FilterChoices), with the reset and Done under
 * them. A one-choice list closes on a pick; a many-choice list stays open.
 */
export function ChoicesPanel({
  clearLabel,
  doneLabel = "Done",
  onDone,
  column,
  ...choices
}: Parameters<typeof FilterChoices>[0] & {
  clearLabel: string
  doneLabel?: string
  onDone: () => void
  /** The filter under a standard table's column name: its rows 8px from the card's edge. */
  column?: boolean
}) {
  const reset = () => (choices.many ? choices.onChange([]) : choices.onChange(""))
  const body = (
    <>
      <FilterChoices {...choices} />
      <PopFoot onReset={reset} resetLabel={clearLabel} canReset={groupOn(choices)}>
        <Button variant="ghost" size="small" onClick={onDone}>
          {doneLabel}
        </Button>
      </PopFoot>
    </>
  )
  return column ? (
    <div className="kit-colf" data-pop="rows">
      {body}
    </div>
  ) : (
    body
  )
}

export type SortDirection = "asc" | "desc"

const SORT_WORDS = { lowest: "lowest first", highest: "highest first", usual: "back to the usual order" }

/**
 * A column heading for a Table. With `onSort`, two small chevrons follow the
 * name: both faint until pressed, then the one in use bright. With `filter`,
 * the name (dotted underline) opens that column's filter, and an orange dot
 * follows it while the filter is on. Give the column `ariaSort` too. With
 * `lock`, a small lock comes first: a standard table's column that can't be
 * changed, in edit mode only (prototype v10); its words say why on hover and
 * to a screen reader.
 */
export function ColumnHeader({
  label,
  sort,
  onSort,
  filter,
  filterOn = false,
  filterWide = false,
  sortWords = SORT_WORDS,
  lock,
  open: openProp,
  onOpenChange,
}: {
  label: string
  /** Whether the filter is open, when the table keeps it (it closes as a column is picked up); left out, the heading keeps it. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Why the column can't be edited, said on hover and to a screen reader; "" when the person may not. Left out: no lock. */
  lock?: string
  /** The column's sort now: null when another column, or none, sorts the list. */
  sort?: SortDirection | null
  onSort?: () => void
  /** The filter's content; `close` shuts the popover after a one-choice pick. */
  filter?: (close: () => void) => ReactNode
  filterOn?: boolean
  /** A wider filter, for a calendar. */
  filterWide?: boolean
  sortWords?: typeof SORT_WORDS
}) {
  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  const setOpen = onOpenChange ?? setOwnOpen
  const next = !sort ? sortWords.lowest : sort === "asc" ? sortWords.highest : sortWords.usual
  return (
    <span className="kit-th">
      {lock !== undefined && (
        <span className="kit-th-lock" title={lock || "You can’t edit this column"}>
          <Icon name="lock" size={16} />
          <span className="sr-only">{lock ? `Can’t be edited: ${lock}` : "You can’t edit this column"}</span>
        </span>
      )}
      {filter ? (
        <BasePopover.Root open={open} onOpenChange={(next) => setOpen(next)} modal="trap-focus">
          <BasePopover.Trigger
            render={
              <button type="button" className="kit-th-name" data-on={filterOn ? "" : undefined} aria-label={`Filter by ${label}${filterOn ? ", on" : ""}`}>
                <span className="kit-th-t">{label}</span>
                {filterOn && <i className="kit-th-dot" aria-hidden="true" />}
              </button>
            }
          />
          <BasePopover.Portal>
            <BasePopover.Positioner side="bottom" align="start" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
              <BasePopover.Popup aria-label={`Filter by ${label}`} className="kit-pop kit-colpop" data-wide={filterWide ? "" : undefined}>
                {filter(() => setOpen(false))}
              </BasePopover.Popup>
            </BasePopover.Positioner>
          </BasePopover.Portal>
        </BasePopover.Root>
      ) : (
        <span>{label}</span>
      )}
      {onSort && (
        <button type="button" className="kit-th-sort" data-icon-host="" aria-label={`Sort by ${label}, ${next}`} onClick={onSort}>
          <i className="kit-th-c" data-up="" data-off={sort === "asc" ? undefined : ""}>
            <Icon name="down" size={16} />
          </i>
          <i className="kit-th-c" data-off={sort === "desc" ? undefined : ""}>
            <Icon name="down" size={16} />
          </i>
        </button>
      )}
    </span>
  )
}

/**
 * The rows on show ("1–50") in a small outlined chip inside the list foot's
 * count (prototype XmeNSdGyrZk4HWkgc7nJnW v12). It opens "Rows per page" with
 * 25, 50 and 100: the kit Select at its chip size, so the keyboard and screen
 * readers treat it as a choice list.
 */
export function RowsChip({
  from,
  to,
  value,
  onChange,
  heading = "Rows per page",
  optionLabel = (rows) => `${rows} rows`,
}: {
  /** The first and last row on show, counted from 1. */
  from: number
  to: number
  value: RowsPerPage
  onChange: (rows: RowsPerPage) => void
  heading?: string
  optionLabel?: (rows: RowsPerPage) => string
}) {
  return (
    <Select
      size="chip"
      align="start"
      options={ROWS_CHOICES.map((rows) => ({ value: String(rows), label: optionLabel(rows) }))}
      value={String(value)}
      onValueChange={(next) => {
        const rows = ROWS_CHOICES.find((each) => String(each) === next)
        if (rows) onChange(rows)
      }}
      placeholder={heading}
      valueText={`${from}–${to}`}
      aria-label={`Rows ${from} to ${to}. ${heading}: ${value}`}
    />
  )
}

/**
 * The list toolbar's row (DESIGN.md, Lists, List toolbar): the search first,
 * taking the room the Selects, the chip picker, the date choice and Filter
 * leave; on a phone the search takes a line of its own and the rest share the
 * row under it. A loading skeleton puts its blocks in the same row. Over a
 * standard table (`table`): Search, Enrollment year, Change view, Filter and
 * the pencil, every one 44px tall with 16px words.
 */
export function ToolsRow({ table, children }: { table?: boolean; children: ReactNode }) {
  return (
    <div className="kit-tools-row" data-table={table ? "" : undefined}>
      {children}
    </div>
  )
}

/**
 * The line under a list's tools saying what is on (DESIGN.md, Lists, Filter
 * button with groups): "Filtered by **Class 1 · Passed**" and Clear filters.
 * Without `filters` it holds a line of its own in the same words' style, such
 * as a search's results in a page title's line (`as="span"`, inside
 * PageHeader's subtitle): "Results for **“asha”** · 3" and Show all.
 */
export function FilterLine({
  filters,
  onClear,
  as: Tag = "p",
  children,
}: {
  filters?: readonly string[]
  onClear?: () => void
  as?: "p" | "span"
  children?: ReactNode
}) {
  return (
    <Tag className="kit-fline">
      {filters ? (
        <>
          Filtered by <b>{filters.join(" · ")}</b>
          {onClear && <TextLink onClick={onClear}>Clear filters</TextLink>}
        </>
      ) : (
        children
      )}
    </Tag>
  )
}

/**
 * A row of filter boxes above a list that sends with Apply (Audit): the
 * boxes at the kit's 44px heights, aligned at their foot, wrapping on a
 * phone, and the actions at the end. A loading skeleton draws it as a div
 * (`as="div"`) with its blocks in FilterFields.
 */
export function FilterBar({ as = "form", children, ...props }: { as?: "form" | "div" } & Omit<ComponentProps<"form">, "className">) {
  if (as === "div") return <div className="kit-fbar">{children}</div>
  return (
    <form className="kit-fbar" {...props}>
      {children}
    </form>
  )
}

/**
 * One box in a FilterBar, by how much room it takes: `date` 260px (two dates
 * share a line on a phone), `narrow` 170px, `medium` 190px, `wide` 300px and
 * growing more (its own line on a phone).
 */
export function FilterField({ size, children }: { size: "date" | "narrow" | "medium" | "wide"; children: ReactNode }) {
  return (
    <div className="kit-ff" data-size={size}>
      {children}
    </div>
  )
}

/** The FilterBar's actions at its end: Apply and a round Clear. On a phone they take a line, Apply filling it. */
export function FilterBarActions({ children }: { children: ReactNode }) {
  return <div className="kit-fbar-acts">{children}</div>
}
