"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { textOf, type CellValue } from "@/lib/table-board"

import type { StandardColumn } from "./standard-table"
import type { Drafts } from "./table-drafts"
import { useInBrowser } from "./use-in-browser"

// A standard table's columns start as wide as their longest value of the
// whole list, not just this page's, so every value shows whole (#811,
// decision 2). Drawing every cell to measure it would be slow, so each
// column's few longest values are picked by their words, drawn once out of
// sight as the table draws them, and remembered by those words.

/** The room round a value: the cell's own padding, and a little over. */
const ROOM = 20 + 8
/** A column with this many different values or fewer has them all measured; a longer one, its longest few. */
const MEASURE_ALL = 12
const MEASURE_LONGEST = 5
const NO_DRAFTS: Drafts = {}

type Candidate<Row> = { id: string; column: StandardColumn<Row>; row: Row; value: CellValue }

let canvas: CanvasRenderingContext2D | null | undefined

/** How wide the words are in the browser's own measure, or their length without one. */
export function wordsWidth(words: string, font: string): number {
  if (canvas === undefined) canvas = document.createElement("canvas").getContext("2d")
  if (!canvas) return words.length
  canvas.font = `${font} ${getComputedStyle(document.body).fontFamily}`
  return canvas.measureText(words).width
}

/** The words a cell shows, for measuring it and for a file. */
export function cellWords<Row>(column: StandardColumn<Row>, row: Row, value: CellValue): string {
  if (column.words) return column.words(row, value)
  if (value === null || value === "") return column.noneLabel ?? "–"
  return column.optionLabel && typeof value === "string" ? column.optionLabel(value) : textOf(value)
}

function candidatesOf<Row>(columns: readonly StandardColumn<Row>[], rows: readonly Row[], rowKey: (row: Row) => string, drafts: Drafts): Candidate<Row>[] {
  return columns.flatMap((column) => {
    const seen = new Map<string, Candidate<Row>>()
    for (const row of rows) {
      const draft = drafts[rowKey(row)]?.[column.key]
      const value = draft ? draft.to : column.value(row)
      const words = cellWords(column, row, value)
      if (!seen.has(words)) seen.set(words, { id: `${column.key}\u0000${words}`, column, row, value })
    }
    if (seen.size <= MEASURE_ALL) return [...seen.values()]
    return [...seen]
      .map(([words, each]) => ({ each, width: wordsWidth(words, "500 14px") }))
      .sort((a, b) => b.width - a.width)
      .slice(0, MEASURE_LONGEST)
      .map(({ each }) => each)
  })
}

/**
 * Each column's width for its longest value, or null until measured (on the
 * server and in its first paint), and what the table draws out of sight to
 * measure the values it hasn't met.
 */
export function useFitWidths<Row>(
  columns: readonly StandardColumn<Row>[],
  rows: readonly Row[],
  rowKey: (row: Row) => string,
  drafts: Drafts,
  draw: (column: StandardColumn<Row>, row: Row, value: CellValue) => ReactNode,
): { widths: Readonly<Record<string, number>> | null; measure: ReactNode } {
  const browser = useInBrowser()
  const box = useRef<HTMLDivElement>(null)
  const [known, setKnown] = useState<Readonly<Record<string, number>>>({})
  // The saved values once, then only the columns with a change again, so an edit doesn't read the whole year for every column.
  const saved = useMemo(() => (browser ? candidatesOf(columns, rows, rowKey, NO_DRAFTS) : []), [browser, columns, rows, rowKey])
  const candidates = useMemo(() => {
    if (!browser) return []
    const changed = new Set(Object.values(drafts).flatMap((cells) => Object.keys(cells)))
    if (changed.size === 0) return saved
    return [
      ...saved.filter((each) => !changed.has(each.column.key)),
      ...candidatesOf(
        columns.filter((column) => changed.has(column.key)),
        rows,
        rowKey,
        drafts,
      ),
    ]
  }, [browser, saved, columns, rows, rowKey, drafts])
  const missing = candidates.filter((each) => !(each.id in known))

  // Words measured before the fonts came in are measured again with them.
  useEffect(() => {
    let live = true
    if (document.fonts && document.fonts.status !== "loaded")
      document.fonts.ready
        .then(() => {
          if (live) setKnown({})
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  useLayoutEffect(() => {
    if (missing.length === 0) return
    const cells = Array.from(box.current?.querySelectorAll<HTMLElement>("[data-fit]") ?? [])
    const next = Object.fromEntries(missing.map((each, at) => [each.id, Math.ceil(cells[at]?.getBoundingClientRect().width ?? 0)]))
    setKnown((now) => ({ ...now, ...next }))
  }, [missing])

  const widths = useMemo(() => {
    if (!browser) return null
    const out: Record<string, number> = {}
    for (const { id, column } of candidates) if (known[id]) out[column.key] = Math.max(out[column.key] ?? 0, known[id] + ROOM)
    return out
  }, [browser, candidates, known])

  const measure =
    missing.length > 0 ? (
      <div ref={box} className="kit-st-fit" aria-hidden="true" inert>
        <table className="kit-tbl kit-st-tbl">
          <tbody>
            {missing.map(({ id, column, row, value }) => {
              const Cell = column.frozen ? "th" : "td"
              return (
                <tr key={id}>
                  <Cell>
                    <span className="kit-st-cv" data-fit="">
                      {draw(column, row, value)}
                    </span>
                  </Cell>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    ) : null

  return { widths, measure }
}
