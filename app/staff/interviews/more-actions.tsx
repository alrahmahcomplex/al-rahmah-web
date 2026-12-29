"use client"

import type { DraftChange, RowDrafts } from "@/components/kit"
import type { School } from "@/lib/services/no-access"
import type { SeenRows, TableState } from "@/lib/table-page"

import { TableMoreWithImport } from "../_table/table-import"
import { INTERVIEWS_TABLE, type BoardRow, type ColumnKey } from "./board"
import { printInterviews, readInterviewsFile } from "./file-actions"
import { planImport, templateSheet } from "./import-plan"

/** The Interviews page's More button (#811): the shared Import, Export and Print, with what this table's file may change. */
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
  return (
    <TableMoreWithImport
      table={INTERVIEWS_TABLE}
      year={year}
      rows={rows}
      state={state}
      shown={shown}
      exportPath="/staff/interviews/export"
      printAction={printInterviews}
      canImport={canImport}
      importing={{
        read: readInterviewsFile,
        template: () => templateSheet(mayEdit),
        plan: (records) => planImport(records, { rows, drafts, mayEdit, sees, today }),
        onImport,
      }}
    />
  )
}
