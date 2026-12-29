"use client"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"

import { fitPaper, PAGE_TEXT, sheetsOf, type PaperPart, type PrintedTable } from "@/lib/table-file"

import { useInBrowser } from "./use-in-browser"
import "./paper-table.css"

// A standard table on paper (#811, prototype AWArJ7kASGbcg3GeC7UyVM v35): A4
// sideways, the school's header on every page, 25 rows a page. The PDF draws
// the same page on the server (lib/table-pdf.ts); a change to one goes to both.

/** What was measured, for the table it was measured from. */
type Fit = { table: PrintedTable; size: number; parts: PaperPart[] }

/**
 * The pages of a table, one after another, at their true size. A table too wide for a page takes smaller text, the same
 * on every page, and one still too wide at the smallest goes over two pages or more (`fitPaper`).
 */
export function PaperPages({ table, pages: only }: { table: PrintedTable; pages?: number }) {
  const root = useRef<HTMLDivElement>(null)
  const [found, setFound] = useState<Fit | null>(null)
  const fit = found?.table === table ? found : null
  // The table is drawn whole first, to be measured.
  useLayoutEffect(() => {
    if (!fit && root.current) setFound(fitTable(root.current, table))
  }, [fit, table])
  const parts = fit?.parts ?? [{ columns: table.columns.map((_, at) => at), shares: [] }]
  const size = { "--paper-text": `${fit?.size ?? PAGE_TEXT.most}px` } as CSSProperties
  return (
    <div ref={root} className="kit-paper" data-measuring={fit ? undefined : ""} style={size}>
      {sheetsOf(table, parts)
        .slice(0, only)
        .map(({ rows, part, foot: [count, of] }, sheet) => (
          <section key={sheet} className="kit-paper-page">
            <header className="kit-paper-head">
              {/* eslint-disable-next-line @next/next/no-img-element -- printed at once, so it is loaded whole, not resized or lazily */}
              <img src="/brand/logo-round.png" alt="" />
              <div>
                <b>{table.school}</b>
                <span>{table.title}</span>
              </div>
              <p>
                {table.stamp}
                <br />
                by {table.by}
              </p>
            </header>
            {table.filters.length > 0 && <p className="kit-paper-filt">Filtered by {table.filters.join(" · ")}</p>}
            <table>
              <colgroup>
                {part.columns.map((column, at) => (
                  <col key={column} style={fit ? { width: `${part.shares[at] * 100}%` } : undefined} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {part.columns.map((column) => (
                    <th key={column} scope="col">
                      {table.columns[column]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((cells, at) => (
                  <tr key={at}>
                    {part.columns.map((column) => (
                      <td key={column}>{cells[column]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="kit-paper-foot">
              <span>{count}</span>
              <span>{of}</span>
            </p>
          </section>
        ))}
    </div>
  )
}

/** The text size and each page's columns, from the widest value of each column as the browser draws it. */
function fitTable(root: HTMLElement, table: PrintedTable): Fit | null {
  const tables = [...root.querySelectorAll("table")]
  const room = tables[0]?.parentElement ? innerWidth(tables[0].parentElement) : 0
  if (!room) return null
  const heads = tables.map((each) => [...each.querySelectorAll("th")])
  const style = getComputedStyle(heads[0][0])
  const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  const widths = heads[0].map((_, at) => (Math.max(...heads.map((row) => row[at].offsetWidth)) - pad) / PAGE_TEXT.most)
  return { table, ...fitPaper(widths, { pad, room, repeat: table.repeat }) }
}

function innerWidth(page: HTMLElement) {
  const style = getComputedStyle(page)
  return page.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
}

/**
 * Prints a table: with one in `table`, its pages go beside the app, out of
 * sight, and the browser's print window opens on them alone. `onDone` runs
 * once that window has closed, to take the pages away.
 */
export function PrintTable({ table, onDone }: { table: PrintedTable | null; onDone: () => void }) {
  const inBrowser = useInBrowser()
  if (!inBrowser || !table) return null
  return createPortal(<Printing table={table} onDone={onDone} />, document.body)
}

// A phone's browser can say the window has closed while it still draws the pages.
const AFTER = 1000

function Printing({ table, onDone }: { table: PrintedTable; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])
  useEffect(() => {
    let live = true
    let wait = 0
    const printed = () => {
      wait = window.setTimeout(() => done.current(), AFTER)
    }
    window.addEventListener("afterprint", printed, { once: true })
    // The letters and every page's logo are in before the pages are drawn. The pages are settled by the time the letters are.
    void document.fonts.ready
      .then(() => Promise.all([...(root.current?.querySelectorAll("img") ?? [])].map((img) => img.decode().catch(() => {}))))
      .then(() => {
        if (live) window.print()
      })
    return () => {
      live = false
      window.clearTimeout(wait)
      window.removeEventListener("afterprint", printed)
    }
  }, [table])
  return (
    <div ref={root} className="kit-printing" aria-hidden="true">
      <style>{"@page { size: A4 landscape; margin: 0; }"}</style>
      <PaperPages table={table} />
    </div>
  )
}
