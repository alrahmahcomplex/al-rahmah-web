"use client"

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import { Checkbox } from "./tick"
import "./kit.css"

export type TableColumn<Row> = {
  /** The heading text. */
  header: ReactNode
  /** The heading as plain words, when `header` is a control (a ColumnHeader): a sticky table names its columns with it. */
  name?: string
  /** The words over each cell when a `stack` table stacks on a phone; the heading's plain words by default. */
  stackLabel?: string
  /** What the cell shows. */
  cell: (row: Row) => ReactNode
  /** `end` right-aligns and never wraps: money and counts. */
  align?: "start" | "end"
  /** With `end`, the cells may wrap after all, so the table fits a phone: counts with words, not money. */
  wrap?: boolean
  /** The cell names its row (a <th scope="row">), as the record's name does. */
  rowHeader?: boolean
  /** The column the rows are sorted by, and which way (aria-sort). Pair it with a ColumnHeader. */
  ariaSort?: "ascending" | "descending"
  /**
   * A fixed width in px. Give every column but one a width and the headings
   * stay put whatever the rows hold, with rows or without; the column left
   * without one takes the rest.
   */
  width?: number
  /** The box column of `pick`, which the table adds itself. */
  pick?: boolean
  /**
   * Where the cell goes when a `stack="lines"` table folds on a phone: `main`
   * and `side` on the first line, `sub` and `sub-side` on the second.
   */
  line?: "main" | "side" | "sub" | "sub-side"
}

/**
 * Ticking rows, to act on several at once (family SMS prototype
 * KA76QVeYBjdbNQn6RD63t9, screen 5): a box before each row that can be
 * ticked, and one in the headings that ticks every such row on show or
 * clears them. A ticked row is on Lavender Whisper. Pair it with a SelectionBar.
 */
export type TablePick<Row> = {
  /** The rows ticked now, by rowKey. */
  picked: ReadonlySet<string>
  onChange: (picked: Set<string>) => void
  /** Whether a row can be ticked; the others have no box. */
  can: (row: Row) => boolean
  /** A row's box's name: "Select ZUHURA SALIM MRISHO". */
  label: (row: Row) => string
  /** The heading box's name: "Select every result ready to send on this page". */
  allLabel: string
  /** The most that can be ticked at once; the other boxes are off once it is reached. */
  most?: number
  /** Every box is off, as while the ticked rows are being acted on. */
  disabled?: boolean
}

export type TableProps<Row> = {
  /** The table's name for a screen reader. */
  label: string
  columns: TableColumn<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string
  /**
   * Makes each row open something (a sheet, a record). The row is focusable,
   * Enter opens it, and it gets Lavender Chrome on hover. `rowLabel` names it.
   */
  onOpen?: (row: Row) => void
  rowLabel?: (row: Row) => string
  /** A bold total row over a thin Indigo Line, one cell per column. */
  total?: ReactNode[]
  /**
   * Rows in 600 among the others, as a cell's bold words: a group's
   * heading row and its subtotal row (Reports' Seats in each stream: a
   * class, its streams, then the class total).
   */
  strongRow?: (row: Row) => boolean
  /** What shows under the headings when there are no rows (an EmptyState); the headings stay. */
  empty?: ReactNode
  /**
   * The headings stay at the top of the stage while the rows scroll under
   * them, below a StickyTools bar when the page has one. Give the columns widths.
   */
  sticky?: boolean
  /** With fixed widths: below this width the table scrolls sideways. */
  minWidth?: number
  /**
   * With fixed widths: 10px of side room in each cell instead of 14px, for a
   * table of eight columns or more (Applicants, prototype D7FoCbSoow7QWMMDAf1MVf v5).
   */
  compact?: boolean
  /**
   * Rows kept folded after the others, such as the fields that match: a fold
   * row at the end opens and closes them, its chevron turning as a
   * Disclosure's does. `label` gives its words, open or closed.
   */
  more?: { rows: Row[]; label: (open: boolean) => ReactNode }
  /**
   * On a phone (under 720px) each row becomes a block: the row's name on top,
   * then each other cell under its column's words (`stackLabel`). The
   * headings stay for a screen reader. For a table of a few columns
   * compared side by side (prototype XscvDpZzbCKhQWiPZ8W8oD v2).
   *
   * `lines`: on a phone (640px and under) each row becomes two short lines
   * instead, its cells placed by their column's `line`: the main words and
   * a quiet side value on the first, the smaller words and a second side
   * value on the second (the Audit's entries).
   */
  stack?: boolean | "lines"
  /**
   * Shown above a `stack` table only while it stacks on a phone (under
   * 720px), where the headings are hidden: what they carried, such as a
   * re-application's two dates. Only with `stack` (not `"lines"`), and not
   * with `sticky`.
   */
  stackIntro?: ReactNode
  /** Ticking rows: a box column before the others. */
  pick?: TablePick<Row>
  /**
   * The table keeps inside its column instead of reaching 8px past each side,
   * and each `small` in a cell sits on a line of its own: a table inside a
   * guided question, such as Register students' fees.
   */
  flush?: boolean
  className?: string
}

/** The box column, 48px, before the others. Its box stops the click, so ticking never opens the row. The standard table takes it too. */
export function pickColumn<Row>(pick: TablePick<Row>, rows: Row[], rowKey: (row: Row) => string): TableColumn<Row> {
  const open = rows.filter(pick.can).map(rowKey)
  const ticked = open.filter((key) => pick.picked.has(key))
  const full = pick.most !== undefined && pick.picked.size >= pick.most
  const all = open.length > 0 && ticked.length === open.length
  const tickAll = (on: boolean) => {
    const next = new Set(pick.picked)
    if (on) for (const key of open) if (pick.most === undefined || next.size < pick.most) next.add(key)
    // Clearing, or a dash that can tick no more (the most are ticked): clear the rows shown.
    if (!on || next.size === pick.picked.size) open.forEach((key) => next.delete(key))
    pick.onChange(next)
  }
  const tick = (key: string) => (on: boolean) => {
    const next = new Set(pick.picked)
    if (on) next.add(key)
    else next.delete(key)
    pick.onChange(next)
  }
  const stop = { onClick: (event: { stopPropagation: () => void }) => event.stopPropagation() }
  return {
    name: pick.allLabel,
    width: 48,
    pick: true,
    header: (
      <span {...stop}>
        <Checkbox
          aria-label={pick.allLabel}
          checked={all}
          indeterminate={!all && ticked.length > 0}
          onCheckedChange={tickAll}
          disabled={pick.disabled || open.length === 0 || (full && ticked.length === 0)}
        />
      </span>
    ),
    cell: (row) => {
      if (!pick.can(row)) return null
      const key = rowKey(row)
      const on = pick.picked.has(key)
      return (
        <span {...stop}>
          <Checkbox aria-label={pick.label(row)} checked={on} onCheckedChange={tick(key)} disabled={pick.disabled || (full && !on)} />
        </span>
      )
    },
  }
}

const plainName = <Row,>(column: TableColumn<Row>) => column.name ?? (typeof column.header === "string" ? column.header : "")

/**
 * A table inside a card (DESIGN.md, Lists): 14px Geist with tabular figures,
 * 12px Slate Quiet headings, a Lavender Mist line between rows. A wide table
 * scrolls sideways inside its card. With `empty`, no rows leave the headings
 * in place over the empty state; with `sticky`, the headings stay in view
 * while the page scrolls (prototype XmeNSdGyrZk4HWkgc7nJnW v9).
 */
export function Table<Row>({
  label,
  columns: given,
  rows,
  rowKey,
  onOpen,
  rowLabel,
  total,
  strongRow,
  empty,
  sticky = false,
  minWidth,
  compact = false,
  more,
  stack = false,
  stackIntro,
  pick,
  flush = false,
  className,
}: TableProps<Row>) {
  const [moreOpen, setMoreOpen] = useState(false)
  const shown = more && moreOpen ? [...rows, ...more.rows] : rows
  const columns = pick ? [pickColumn(pick, rows, rowKey), ...given] : given
  const body = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const headScroll = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  const fixed = columns.some((column) => column.width !== undefined)
  const tableStyle: CSSProperties | undefined = fixed ? { minWidth } : undefined

  // The empty state stays centred in the part of a wide table that shows.
  useEffect(() => {
    const scroller = body.current
    if (!scroller || typeof ResizeObserver === "undefined") return
    const fit = () => scroller.style.setProperty("--kit-tw-w", `${scroller.clientWidth}px`)
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(scroller)
    return () => watch.disconnect()
  }, [])

  // A sticky heading knows when it has left its place, to show its shadow, and where the stage is,
  // so the wash outside its corners lines up with the stage's own (v13).
  useEffect(() => {
    const bar = head.current
    const scroller = bar?.closest<HTMLElement>("[data-stage-scroll]")
    if (!sticky || !bar || !scroller) return
    const check = () => {
      const stage = (scroller.parentElement ?? scroller).getBoundingClientRect()
      const box = bar.getBoundingClientRect()
      bar.style.setProperty("--kit-stage-w", `${stage.width}px`)
      bar.style.setProperty("--kit-stage-h", `${stage.height}px`)
      bar.style.setProperty("--kit-head-x", `${box.left - stage.left}px`)
      bar.style.setProperty("--kit-head-y", `${box.top - stage.top}px`)
      const place = bar.parentElement?.getBoundingClientRect().top ?? 0
      setStuck(box.top - place > 1)
    }
    check()
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check)
    watch?.observe(bar)
    watch?.observe(scroller)
    scroller.addEventListener("scroll", check, { passive: true })
    return () => {
      watch?.disconnect()
      scroller.removeEventListener("scroll", check)
    }
  }, [sticky])

  const open = (row: Row) => (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key !== "Enter" || event.target !== event.currentTarget) return
    event.preventDefault()
    onOpen?.(row)
  }
  const colgroup = fixed && (
    <colgroup>
      {columns.map((column, i) => (
        <col key={i} style={column.width !== undefined ? { width: column.width } : undefined} />
      ))}
    </colgroup>
  )
  const headings = (
    <tr>
      {columns.map((column, i) => (
        <th
          key={i}
          scope={sticky ? undefined : "col"}
          aria-sort={sticky ? undefined : column.ariaSort}
          data-align={column.align === "end" ? "end" : undefined}
          className={column.pick ? "kit-pick" : undefined}
        >
          {column.header}
        </th>
      ))}
    </tr>
  )
  const table = (
    <table
      className="kit-tbl"
      aria-label={label}
      data-fixed={fixed ? "" : undefined}
      data-compact={fixed && compact ? "" : undefined}
      data-stack={stack === true ? "" : undefined}
      data-lines={stack === "lines" ? "" : undefined}
      style={tableStyle}
    >
      {colgroup}
      {sticky ? (
        // The headings a screen reader reads; the ones shown sit in the bar above.
        <thead className="kit-sr-head">
          <tr>
            {columns.map((column, i) => (
              <th key={i} scope="col" aria-sort={column.ariaSort}>
                <span>{plainName(column)}</span>
              </th>
            ))}
          </tr>
        </thead>
      ) : (
        <thead>{headings}</thead>
      )}
      <tbody>
        {shown.map((row) => (
          <tr
            key={rowKey(row)}
            className={onOpen ? "kit-tr-open" : undefined}
            data-picked={pick?.picked.has(rowKey(row)) ? "" : undefined}
            data-strong={strongRow?.(row) ? "" : undefined}
            tabIndex={onOpen ? 0 : undefined}
            aria-label={onOpen ? rowLabel?.(row) : undefined}
            onClick={onOpen ? () => onOpen(row) : undefined}
            onKeyDown={onOpen ? open(row) : undefined}
          >
            {columns.map((column, i) => {
              const Cell = column.rowHeader ? "th" : "td"
              return (
                <Cell
                  key={i}
                  scope={column.rowHeader ? "row" : undefined}
                  data-align={column.align === "end" ? "end" : undefined}
                  data-wrap={column.wrap ? "" : undefined}
                  data-label={stack === true && !column.rowHeader && !column.pick ? (column.stackLabel ?? plainName(column)) || undefined : undefined}
                  data-line={stack === "lines" ? column.line : undefined}
                  className={column.pick ? "kit-pick" : undefined}
                >
                  {column.cell(row)}
                </Cell>
              )
            })}
          </tr>
        ))}
        {more && more.rows.length > 0 && (
          <tr className="kit-tr-fold">
            <td colSpan={columns.length}>
              <div className="kit-dsc" data-open={moreOpen ? "" : undefined}>
                <button type="button" className="kit-dsc-btn" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
                  <Icon name="down" size={16} className="kit-dsc-chev" />
                  <span>{more.label(moreOpen)}</span>
                </button>
              </div>
            </td>
          </tr>
        )}
        {rows.length === 0 && !more?.rows.length && empty && (
          <tr className="kit-tr-empty">
            <td colSpan={columns.length}>
              <div className="kit-tr-empty-in">{empty}</div>
            </td>
          </tr>
        )}
      </tbody>
      {total && (
        <tfoot>
          <tr>
            {(pick ? [null, ...total] : total).map((cell, i) => (
              <td key={i} data-align={columns[i]?.align === "end" ? "end" : undefined} data-wrap={columns[i]?.wrap ? "" : undefined}>
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  )
  const scrollArea = (
    // A wide table scrolls sideways; when no row takes focus, the scroll area does, so a keyboard can scroll it.
    <div
      ref={body}
      className={cn("kit-tw", className)}
      data-flush={flush ? "" : undefined}
      role={onOpen ? undefined : "region"}
      aria-label={onOpen ? undefined : label}
      tabIndex={onOpen ? undefined : 0}
      onScroll={sticky ? (event) => headScroll.current && (headScroll.current.scrollLeft = event.currentTarget.scrollLeft) : undefined}
    >
      {table}
    </div>
  )
  if (!sticky)
    return stackIntro && stack === true ? (
      <>
        <div className="kit-tbl-stackintro">{stackIntro}</div>
        {scrollArea}
      </>
    ) : (
      scrollArea
    )
  return (
    <div className="kit-tbl-stick">
      <div ref={head} className="kit-tbl-head" data-stuck={stuck ? "" : undefined}>
        {/* Tabbing to a heading off to the side scrolls the bar; the rows follow it, as it follows them. */}
        <div ref={headScroll} className="kit-tw kit-tw-head" onScroll={(event) => body.current && (body.current.scrollLeft = event.currentTarget.scrollLeft)}>
          <table className="kit-tbl" role="presentation" data-fixed={fixed ? "" : undefined} data-compact={fixed && compact ? "" : undefined} style={tableStyle}>
            {colgroup}
            <thead>{headings}</thead>
          </table>
        </div>
      </div>
      {scrollArea}
    </div>
  )
}

/**
 * A figure in a table cell that needs attention, such as no empty seat or
 * children over the seats on Reports (#590, prototype "Class Over Places"
 * v3): Red and bold. Without a tone it is a plain figure.
 */
export function TableFigure({ tone, children }: { tone?: "bad"; children: ReactNode }) {
  return (
    <span className="kit-fig" data-tone={tone}>
      {children}
    </span>
  )
}

/**
 * A row's name cell on the standard list page (DESIGN.md, Lists): the name in
 * 600 Ink with any tags after it, and a quiet line under it, such as the
 * Admission Number or the mobile. A closed row's name turns Slate Soft.
 */
export function NameCell({
  name,
  caption,
  tags,
  closed,
  shortCaption,
  id,
  className,
}: {
  name: ReactNode
  /** The quiet line under the name; a link in it stays a link (Reopening requests' Admission Number). */
  caption?: ReactNode
  /** The caption wraps at 16rem, for a free note that would otherwise run across the table (Promo codes). */
  shortCaption?: boolean
  tags?: ReactNode
  closed?: boolean
  /** An anchor on the cell, such as a fee band's. */
  id?: string
  className?: string
}) {
  return (
    <span id={id} className={cn("kit-namecell", className)}>
      <span className="kit-namecell-top">
        <span className="kit-namecell-name" data-closed={closed ? "" : undefined}>
          {name}
        </span>
        {tags}
      </span>
      {caption != null && caption !== false && <span className="kit-namecell-cap" data-short={shortCaption ? "" : undefined}>{caption}</span>}
    </span>
  )
}

/**
 * A quiet line under a cell's value, as NameCell's caption draws it: 12.5px
 * Slate Quiet, 2px below (step 2 prototype, Two-line cells). Several stack,
 * one per line. Import's rows (a refused row's reason, a created row's notes) and the
 * Re-application comparison (Typed as, Matches now).
 */
export function CellNote({ className, children }: { className?: string; children: ReactNode }) {
  return <small className={cn("kit-cellnote", className)}>{children}</small>
}
