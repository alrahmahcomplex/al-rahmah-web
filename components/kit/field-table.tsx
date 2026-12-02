import { useId, type CSSProperties, type ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

export type FieldTableColumn = {
  /** The column's heading, above its boxes ("Day", "Share"). */
  heading: string
  /** A 7rem column (4.8rem on a phone), for a short figure such as a share in %. Otherwise the columns share the room. */
  narrow?: boolean
}

export type FieldTableProps = {
  /** The table's name, read before its cells ("Annual school fees"). */
  label: string
  columns: readonly FieldTableColumn[]
  /** Each row's name, at the start of the row ("Nursery", "First"). */
  rows: readonly string[]
  /**
   * The box at one row and column. Give it `aria-labelledby={labelledBy}`,
   * which names it by its row and its column ("Nursery Day").
   */
  cell: (at: { row: number; column: number; labelledBy: string }) => ReactNode
  /** Short row names stay on the row's line on a phone, in a 5rem column (3.2rem on a phone). Otherwise a phone puts the name above its boxes. */
  shortNames?: boolean
  className?: string
}

/**
 * Boxes in columns (owner 2 Dec 2026, the fee schedule): one heading for each
 * column and a name at the start of each row, so no box needs a label of its
 * own. A table to assistive technology: each box is named by its row and its
 * column. On a phone a row's name sits above its boxes, unless `shortNames`.
 */
export function FieldTable({ label, columns, rows, cell, shortNames, className }: FieldTableProps) {
  const id = useId()
  const head = (column: number) => `${id}-c${column}`
  const name = (row: number) => `${id}-r${row}`
  const track = (wide: string, narrow: string) => columns.map((column) => (column.narrow ? narrow : wide)).join(" ")
  const style = {
    "--kit-ft-cols": `${shortNames ? "5rem" : "minmax(0, 1.3fr)"} ${track("minmax(0, 1fr)", "7rem")}`,
    "--kit-ft-cols-phone": `${shortNames ? "3.2rem " : ""}${track("minmax(0, 1fr)", "4.8rem")}`,
  } as CSSProperties

  return (
    <div role="table" aria-label={label} className={cn("kit-ftable", className)} data-short={shortNames ? "" : undefined} style={style}>
      <div role="row" className="kit-ft-row">
        <span role="cell" className="kit-ft-corner" />
        {columns.map((column, c) => (
          <span key={column.heading} role="columnheader" id={head(c)} className="kit-ft-head">
            {column.heading}
          </span>
        ))}
      </div>
      {rows.map((row, r) => (
        <div key={row} role="row" className="kit-ft-row">
          <span role="rowheader" id={name(r)} className="kit-ft-name">
            {row}
          </span>
          {columns.map((column, c) => (
            <div key={column.heading} role="cell" className="kit-ft-cell">
              {cell({ row: r, column: c, labelledBy: `${name(r)} ${head(c)}` })}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
