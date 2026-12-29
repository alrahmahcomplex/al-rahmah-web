"use client"

import { useRef, useState } from "react"

import { ImportSheet, toast, type DraftChange } from "@/components/kit"
import { saveWorkbook } from "@/lib/download"
import { counted } from "@/lib/format"
import { importFileMessage } from "@/lib/import"
import { orLost } from "@/lib/save"
import type { TableSheet } from "@/lib/table-file"

import { IMPORT_ACCEPT, IMPORT_LIMITS, refusedSheet, type ImportAnswer, type ImportPlan, type ImportRows } from "./import-plan"
import { TableMore, type MoreItem, type TableMoreProps } from "./table-more"

const READ_LOST = "The file could not be read. Check your connection and choose it again."

/** What a page gives Import. */
export type TableImport<Key extends string> = {
  /** The page's Server Action that reads the file (`readImport`). */
  read: (form: FormData) => Promise<ImportAnswer<Key>>
  template: () => TableSheet
  /** What the file's rows would change (`planRows`). */
  plan: (rows: ImportRows<Key>) => ImportPlan
  /** Puts the changes in the table, for Save to check: edit mode's `put`. */
  onImport: (changes: readonly DraftChange[]) => void
}

/**
 * The More button of a table page with Import (#811, prototype
 * AWArJ7kASGbcg3GeC7UyVM v35; shared since #828): Import, for staff who can
 * edit a column and never on a phone, then the shared Export and Print, for
 * everyone who sees the table.
 */
export function TableMoreWithImport<Row, Key extends string>({
  canImport,
  importing: { read, template, plan: planOf, onImport },
  ...page
}: Omit<TableMoreProps<Row>, "items" | "buttonRef"> & { canImport: boolean; importing: TableImport<Key> }) {
  const { key, nouns } = page.table
  const more = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ name: string; rows: ImportRows<Key> | null } | null>(null)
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
    const answer = await orLost(() => read(form), { ok: false as const, message: READ_LOST })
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
      <TableMore {...page} items={items} buttonRef={more} />
      <ImportSheet
        open={open && canImport}
        onOpenChange={(next) => !next && close()}
        title={`Import ${nouns[1]}`}
        finalFocus={more}
        problem={problem}
        accept={IMPORT_ACCEPT}
        file={picked && { name: picked.name, rows: picked.rows?.length ?? null }}
        onFile={(file) => void pick(file)}
        onTemplate={() => void saveWorkbook(`${key}-import-template.xlsx`, template())}
        onCheck={() => picked?.rows && setPlan(planOf(picked.rows))}
        review={plan && { changes: plan.changes.length, rows: plan.rows, refused: plan.refused, locked: plan.locked }}
        onPut={() => {
          if (!plan) return
          onImport(plan.changes)
          toast(`${counted(plan.changes.length, "change")} from the file. Check them, then Save.`, { tone: "good" })
          close()
        }}
        onRefused={() => plan && void saveWorkbook(`${key}-rows-left-out.xlsx`, refusedSheet(plan.refused))}
      />
    </>
  )
}
