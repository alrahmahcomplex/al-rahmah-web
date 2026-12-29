"use client"

import { useRef, useState, useTransition, type RefObject } from "react"

import type { IconName } from "@/components/icons"
import { ActionMenuItem, ExportSheet, MoreMenu, PrintSheet, PrintTable, toast, type ScopeCounts } from "@/components/kit"
import { saveFile } from "@/lib/download"
import { counted } from "@/lib/format"
import type { Permission } from "@/lib/permissions"
import { orLost } from "@/lib/save"
import type { PrintedTable, TableOutput, TableScope } from "@/lib/table-file"
import { fullTableColumns, scopeRows, takenColumns } from "@/lib/table-out"
import { tableQuery, type SeenRows, type TablePage, type TableState } from "@/lib/table-page"

import type { PrintAnswer, TakeOutAsk } from "./take-out"

// No answer, or one that is no file and no refusal of the route's own: the connection dropped, or the sign-in ended.
const EXPORT_LOST = "The file could not be downloaded. Check your connection, reload the page and try again."
const NO_PERMISSIONS: readonly Permission[] = []

const SHEETS = { export: { icon: "download", label: "Export" }, print: { icon: "print", label: "Print" } } as const

/** One line of the More menu: Export or Print, which this file does, or the page's own. */
export type MoreItem = "export" | "print" | { icon: IconName; label: string; onClick: () => void }

export type TableMoreProps<Row> = {
  table: TablePage<Row>
  /** The enrollment year on show; left out on a page without one. */
  year?: number | null
  /** Every row of the list, from the server's `seenRows` or `readSeenRows`. */
  rows: SeenRows<Row>
  /** How many rows the whole list has, when `rows` is only the list a link opened: what the two choices without filters take. */
  wholeCount?: number
  state: TableState
  /** The keys of the columns on screen, in their order. */
  shown: readonly string[]
  items: readonly MoreItem[]
  /** The page's export route (`exportTable`). */
  exportPath: string
  /** The page's print action (`printTable`). */
  printAction: (ask: TakeOutAsk) => Promise<PrintAnswer>
  /** The person's permissions, on a page with a column that needs one (`needsToSee`, `needsToTakeOut`). Left out, those columns are too. The server checks them itself. */
  permissions?: readonly Permission[]
  /** The More button, for a sheet of the page's own to give the keyboard back to. */
  buttonRef?: RefObject<HTMLButtonElement | null>
}

/**
 * A table page's More button (#811, prototype AWArJ7kASGbcg3GeC7UyVM v35;
 * shared since #815): the page's items in the page's order, and the Export
 * and Print sheets. Both take the saved values, read again on the server,
 * which records each. The last choices stay until the page is left.
 */
export function TableMore<Row>({
  table,
  year = null,
  rows,
  wholeCount = rows.length,
  state,
  shown,
  items,
  exportPath,
  printAction,
  permissions = NO_PERMISSIONS,
  buttonRef,
}: TableMoreProps<Row>) {
  const ownRef = useRef<HTMLButtonElement>(null)
  const more = buttonRef ?? ownRef
  const [open, setOpen] = useState<"export" | "print" | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [scope, setScope] = useState<TableScope>("current_view")
  const [printScope, setPrintScope] = useState<TableScope>("current_view")
  const [output, setOutput] = useState<TableOutput>("xlsx")
  const [pending, start] = useTransition()
  // The pages wait for the Print sheet to be gone before the browser's own window covers the screen.
  const waiting = useRef<PrintedTable | null>(null)
  const [printing, setPrinting] = useState<PrintedTable | null>(null)

  const show = (sheet: "export" | "print") => {
    setProblem(null)
    setOpen(sheet)
  }
  const close = () => setOpen(null)

  const all = takenColumns(table, permissions)
  const taken = shown.filter((key) => all.includes(key))
  const counts: ScopeCounts = {
    current_view: { columns: taken.length, rows: scopeRows(table, "current_view", rows, state).length },
    unfiltered: { columns: taken.length, rows: wholeCount },
    full: { columns: fullTableColumns(table, permissions).length, rows: wholeCount },
  }
  const ask = (choice: TableScope): TakeOutAsk => ({
    year: year === null ? "" : String(year),
    scope: choice,
    list: tableQuery(table, { ...state, open: null, page: 1 }).toString(),
    columns: taken,
  })

  const download = () => {
    setProblem(null)
    start(async () => {
      const { year: asked, scope: choice, list, columns } = ask(scope)
      const body = new URLSearchParams([["year", asked], ["scope", choice], ["output", output], ["list", list], ...columns.map((key) => ["col", key])])
      try {
        const answer = await fetch(exportPath, { method: "POST", body, cache: "no-store" })
        const name = /filename="([^"]+)"/.exec(answer.headers.get("Content-Disposition") ?? "")?.[1]
        if (!answer.ok || !name) {
          const said = !answer.ok && (answer.headers.get("Content-Type") ?? "").startsWith("text/plain") ? await answer.text() : EXPORT_LOST
          setProblem(said)
          return
        }
        saveFile(await answer.blob(), name)
        toast(`Exported ${counted(Number(answer.headers.get("X-Row-Count")), ...table.nouns)} to ${name}.`, { tone: "good" })
        close()
      } catch {
        setProblem(EXPORT_LOST)
      }
    })
  }

  const print = () => {
    setProblem(null)
    start(async () => {
      const lost = `The ${table.nouns[1]} could not be printed. Check your connection, reload the page and try again.`
      const answer = await orLost(() => printAction(ask(printScope)), { ok: false as const, message: lost })
      if (!answer.ok) {
        setProblem(answer.message)
        return
      }
      waiting.current = answer.table
      toast(`Printing ${counted(answer.count, ...table.nouns)}.`, { tone: "good" })
      close()
    })
  }

  const lines = items.map((item) => (typeof item === "string" ? { ...SHEETS[item], onClick: () => show(item) } : item))

  return (
    <>
      <MoreMenu ref={more}>
        {lines.map(({ icon, label, onClick }) => (
          <ActionMenuItem key={label} icon={icon} onClick={onClick}>
            {label}
          </ActionMenuItem>
        ))}
      </MoreMenu>
      <ExportSheet
        open={open === "export"}
        onOpenChange={(next) => !next && close()}
        title={`Export ${table.nouns[1]}`}
        finalFocus={more}
        problem={problem}
        counts={counts}
        scope={scope}
        onScope={setScope}
        output={output}
        onOutput={setOutput}
        onDownload={download}
        pending={pending}
      />
      <PrintSheet
        open={open === "print"}
        onOpenChange={(next) => !next && close()}
        onClosed={() => {
          setPrinting(waiting.current)
          waiting.current = null
        }}
        title={`Print ${table.nouns[1]}`}
        finalFocus={more}
        problem={problem}
        counts={counts}
        scope={printScope}
        onScope={setPrintScope}
        onPrint={print}
        pending={pending}
      />
      <PrintTable table={printing} onDone={() => setPrinting(null)} />
    </>
  )
}
