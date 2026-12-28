"use client"

import { useRef, useState } from "react"

import { ImportSheet, toast, type DraftChange, type RowDrafts } from "@/components/kit"
import { saveWorkbook } from "@/lib/download"
import { counted } from "@/lib/format"
import { importFileMessage } from "@/lib/import"
import { orLost } from "@/lib/save"
import type { School } from "@/lib/services/no-access"
import type { SeenRows, TableState } from "@/lib/table-page"

import { TableMore, type MoreItem } from "../_table/table-more"
import { INTERVIEWS_TABLE, type BoardRow, type ColumnKey } from "./board"
import { printInterviews, readInterviewsFile } from "./file-actions"
import { IMPORT_ACCEPT, IMPORT_LIMITS, planImport, refusedSheet, templateSheet, type ImportPlan, type ImportRows } from "./import-plan"

const READ_LOST = "The file could not be read. Check your connection and choose it again."

/**
 * The Interviews page's More button (#811, prototype AWArJ7kASGbcg3GeC7UyVM
 * v35): Import, for staff who can edit a column and never on a phone, then
 * the shared Export and Print, for everyone who sees the table.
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
  rows: SeenRows<BoardRow>
  state: TableState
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
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ name: string; rows: ImportRows | null } | null>(null)
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const reading = useRef(0)

  const show = () => {
    setProblem(null)
    setPicked(null)
    setPlan(null)
    setOpen(true)
  }
  const close = () => {
    reading.current += 1
    setOpen(false)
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

  const items: MoreItem[] = [...(canImport ? [{ icon: "upload" as const, label: "Import", onClick: show }] : []), "export", "print"]
  return (
    <>
      <TableMore table={INTERVIEWS_TABLE} year={year} rows={rows} state={state} shown={shown} items={items} exportPath="/staff/interviews/export" printAction={printInterviews} buttonRef={more} />
      <ImportSheet
        open={open && canImport}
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
    </>
  )
}
