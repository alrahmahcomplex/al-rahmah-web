"use client"

import { useEffect, useRef, type RefObject } from "react"
import { createPortal } from "react-dom"

import { fitText, pageFoot, pagesOf, PAGE_TEXT, type PrintedTable } from "@/lib/table-file"

import { useInBrowser } from "./use-in-browser"
import "./paper-table.css"

// A standard table on paper (#811, prototype AWArJ7kASGbcg3GeC7UyVM v35): A4
// sideways, the school's header on every page, 25 rows a page. The PDF draws
// the same page on the server (lib/table-pdf.ts); a change to one goes to both.

/** The pages of a table, one after another, at their true size. A page the table is too wide for takes smaller text, the same on every page. */
export function PaperPages({ table, pages: only }: { table: PrintedTable; pages?: number }) {
  const root = useRef<HTMLDivElement>(null)
  useFit(root, table)
  const pages = pagesOf(table.rows).slice(0, only)
  return (
    <div ref={root} className="kit-paper">
      {pages.map((rows, page) => {
        const [count, of] = pageFoot(table, page)
        return (
          <section key={page} className="kit-paper-page">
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
                {table.columns.map((label) => (
                  <col key={label} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {table.columns.map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((cells, at) => (
                  <tr key={at}>
                    {cells.map((text, column) => (
                      <td key={column}>{text}</td>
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
        )
      })}
    </div>
  )
}

/** Sets the text size and the columns' widths, once for every page, from the widest value of each column. */
function useFit(root: RefObject<HTMLDivElement | null>, table: PrintedTable) {
  useEffect(() => {
    if (root.current) fitPages(root.current)
  }, [root, table])
}

function fitPages(root: HTMLElement) {
  const tables = [...root.querySelectorAll("table")]
  const room = tables[0]?.parentElement ? innerWidth(tables[0].parentElement) : 0
  if (!room) return
  root.dataset.measuring = ""
  root.style.setProperty("--paper-text", `${PAGE_TEXT.most}px`)
  const heads = tables.map((each) => [...each.querySelectorAll("th")])
  const style = getComputedStyle(heads[0][0])
  const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  // Each column's widest text at the largest size; a smaller size takes it down in step.
  const widest = heads[0].map((_, at) => Math.max(...heads.map((row) => row[at].offsetWidth)) - pad)
  const widths = (size: number) => widest.map((each) => (each * size) / PAGE_TEXT.most + pad)
  const sum = (each: number[]) => each.reduce((a, b) => a + b, 0)
  const size = fitText((at) => sum(widths(at)), room)
  const fitted = widths(size)
  root.style.setProperty("--paper-text", `${size}px`)
  for (const each of tables) each.querySelectorAll("col").forEach((col, at) => (col.style.width = `${(fitted[at] / sum(fitted)) * 100}%`))
  delete root.dataset.measuring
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
    // The logo and the letters are in before the pages are drawn.
    const ready = [...(root.current?.querySelectorAll("img") ?? [])].map((img) => img.decode().catch(() => {}))
    void Promise.all([document.fonts.ready, ...ready]).then(() => {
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
