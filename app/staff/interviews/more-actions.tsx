"use client"

import { useRef, useState, useTransition } from "react"

import { ActionMenuItem, ExportSheet, ImportSheet, MoreMenu, PrintSheet, PrintTable, toast, type DraftChange, type RowDrafts, type ScopeCounts } from "@/components/kit"
import { saveFile, saveWorkbook } from "@/lib/download"
import { counted } from "@/lib/format"
import { importFileMessage } from "@/lib/import"
import { orLost } from "@/lib/save"
import type { School } from "@/lib/services/no-access"
import type { PrintedTable, TableOutput, TableScope } from "@/lib/table-file"

import { boardQuery, INTERVIEW_COLUMNS, type BoardRow, type BoardState, type ColumnKey } from "./board"
import { printInterviews, readInterviewsFile } from "./file-actions"
import { IMPORT_ACCEPT, IMPORT_LIMITS, planImport, refusedSheet, templateSheet, type ImportPlan, type ImportRows } from "./import-plan"
import { scopeRows } from "./table-out"

const EXPORT_PATH = "/staff/interviews/export"
// No answer, or one that is no file and no refusal of the route's own: the connection dropped, or the sign-in ended.
const EXPORT_LOST = "The file could not be downloaded. Check your connection, reload the page and try again."
const PRINT_LOST = "The interviews could not be printed. Check your connection, reload the page and try again."
const READ_LOST = "The file could not be read. Check your connection and choose it again."

/**
 * The Interviews page's More button (#811, prototype AWArJ7kASGbcg3GeC7UyVM
 * v35): Import, for staff who can edit a column and never on a phone, then
 * Export and Print, for everyone who sees the table. Export and Print take
 * the saved values, read again on the server, which records each. The last
 * choices stay until the page is left.
 */
export function MoreActions({
  year,
  rows,
  state,
  shown,
  canImport,
  mayEdit,
  sees,
  today,
  drafts,
  onImport,
}: {
  year: number
  rows: readonly BoardRow[]
  state: BoardState
  /** The columns on screen, in their order. */
  shown: readonly ColumnKey[]
  canImport: boolean
  mayEdit: (key: ColumnKey) => boolean
  sees: readonly School[]
  today: string
  /** A row's changes not saved yet. */
  drafts: (id: string) => RowDrafts | undefined
  /** Puts a file's changes in the table, for Save to check. */
  onImport: (changes: readonly DraftChange[]) => void
}) {
  const more = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<"import" | "export" | "print" | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [scope, setScope] = useState<TableScope>("current_view")
  const [printScope, setPrintScope] = useState<TableScope>("current_view")
  const [output, setOutput] = useState<TableOutput>("xlsx")
  const [pending, start] = useTransition()
  // The pages wait for the Print sheet to be gone before the browser's own window covers the screen.
  const waiting = useRef<PrintedTable | null>(null)
  const [printing, setPrinting] = useState<PrintedTable | null>(null)
  const [picked, setPicked] = useState<{ name: string; rows: ImportRows | null } | null>(null)
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const reading = useRef(0)

  const show = (sheet: "import" | "export" | "print") => {
    setProblem(null)
    setPicked(null)
    setPlan(null)
    setOpen(sheet)
  }
  const close = () => {
    reading.current += 1
    setOpen(null)
  }

  const counts: ScopeCounts = {
    current_view: { columns: shown.length, rows: scopeRows("current_view", rows, state).length },
    unfiltered: { columns: shown.length, rows: rows.length },
    full: { columns: INTERVIEW_COLUMNS.length, rows: rows.length },
  }
  const list = () => boardQuery({ ...state, open: null, page: 1 }).toString()

  const download = () => {
    setProblem(null)
    start(async () => {
      const body = new URLSearchParams([["year", String(year)], ["scope", scope], ["output", output], ["list", list()], ...shown.map((key) => ["col", key])])
      try {
        const answer = await fetch(EXPORT_PATH, { method: "POST", body, cache: "no-store" })
        const name = /filename="([^"]+)"/.exec(answer.headers.get("Content-Disposition") ?? "")?.[1]
        if (!answer.ok || !name) {
          const said = !answer.ok && (answer.headers.get("Content-Type") ?? "").startsWith("text/plain") ? await answer.text() : EXPORT_LOST
          setProblem(said)
          return
        }
        saveFile(await answer.blob(), name)
        toast(`Exported ${counted(Number(answer.headers.get("X-Row-Count")), "interview")} to ${name}.`, { tone: "good" })
        close()
      } catch {
        setProblem(EXPORT_LOST)
      }
    })
  }

  const print = () => {
    setProblem(null)
    start(async () => {
      const answer = await orLost(() => printInterviews({ year: String(year), scope: printScope, list: list(), columns: shown }), { ok: false as const, message: PRINT_LOST })
      if (!answer.ok) {
        setProblem(answer.message)
        return
      }
      waiting.current = answer.table
      toast(`Printing ${counted(answer.count, "interview")}.`, { tone: "good" })
      close()
    })
  }

  // The file is read as soon as it is picked, so its rows show before Check the file.
  const pick = async (file: File | null) => {
    const turn = (reading.current += 1)
    setProblem(null)
    if (!file) return setPicked(null)
    if (file.size > IMPORT_LIMITS.maxBytes) {
      setPicked(null)
      return setProblem(importFileMessage({ kind: "too-large", maxBytes: IMPORT_LIMITS.maxBytes }).en)
    }
    setPicked({ name: file.name, rows: null })
    const form = new FormData()
    form.set("file", file)
    const answer = await orLost(() => readInterviewsFile(form), { ok: false as const, message: READ_LOST })
    if (turn !== reading.current) return
    if (answer.ok) setPicked({ name: file.name, rows: answer.rows })
    else {
      setPicked(null)
      setProblem(answer.message)
    }
  }

  return (
    <>
      <MoreMenu ref={more}>
        {canImport && (
          <ActionMenuItem icon="upload" onClick={() => show("import")}>
            Import
          </ActionMenuItem>
        )}
        <ActionMenuItem icon="download" onClick={() => show("export")}>
          Export
        </ActionMenuItem>
        <ActionMenuItem icon="print" onClick={() => show("print")}>
          Print
        </ActionMenuItem>
      </MoreMenu>
      <ExportSheet
        open={open === "export"}
        onOpenChange={(next) => !next && close()}
        title="Export interviews"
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
        title="Print interviews"
        finalFocus={more}
        problem={problem}
        counts={counts}
        scope={printScope}
        onScope={setPrintScope}
        onPrint={print}
        pending={pending}
      />
      <ImportSheet
        open={open === "import" && canImport}
        onOpenChange={(next) => !next && close()}
        title="Import interviews"
        finalFocus={more}
        problem={problem}
        accept={IMPORT_ACCEPT}
        file={picked && { name: picked.name, rows: picked.rows?.length ?? null }}
        onFile={(file) => void pick(file)}
        onTemplate={() => void saveWorkbook("interviews-import-template.xlsx", templateSheet(mayEdit))}
        onCheck={() => picked?.rows && setPlan(planImport(picked.rows, { rows, drafts, mayEdit, sees, today }))}
        review={plan && { changes: plan.changes.length, rows: plan.rows, refused: plan.refused, locked: plan.locked }}
        onPut={() => {
          if (!plan) return
          onImport(plan.changes)
          toast(`${counted(plan.changes.length, "change")} from the file. Check them, then Save.`, { tone: "good" })
          close()
        }}
        onRefused={() => plan && void saveWorkbook("interviews-rows-left-out.xlsx", refusedSheet(plan.refused))}
      />
      <PrintTable table={printing} onDone={() => setPrinting(null)} />
    </>
  )
}
