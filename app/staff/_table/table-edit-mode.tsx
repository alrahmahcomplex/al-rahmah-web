"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import {
  ConfirmPopup,
  countDrafts,
  SaveCheck,
  TableSaveBar,
  toast,
  useDrafts,
  useLeaveGuard,
  wrongCells,
  type DraftStore,
  type SaveCheckRow,
  type StandardColumn,
  type TableEditing,
} from "@/components/kit"
import { orLost } from "@/lib/save"
import type { CellValue } from "@/lib/table-board"

import { discardTitle, landSave, leaveTitle, NOT_SAVED, type ChangeNote, type EditedRow, type Landed, type Refused, type SaveAnswer, type TableEditRules } from "./table-edits"

// Edit mode's parts on a table page (#799, prototype v10; shared since #820),
// drawn by use-table-edits.tsx once the pencil is pressed or when changes wait
// from before a reload: the Save bar under the toolbar, the Save check,
// Discard and leaving with changes. The changes wait in the table's draft
// store, kept in the tab's session storage, until they are saved.

export type EditModeProps<Row extends { id: string }> = {
  store: DraftStore
  rows: readonly Row[]
  columns: readonly StandardColumn<Row>[]
  edit: TableEditing<Row>
  rules: TableEditRules<Row>
  editing: boolean
  refused: Refused
  setRefused: (next: (now: Refused) => Refused) => void
  // Turning off the pencil with changes waiting: asks Save, Discard or Keep editing. Another list asks the same through the leave guard.
  waiting: (() => void) | null
  onWaitingDone: () => void
}

/** A column's value as its cell says it. */
function shownValue<Row>(column: StandardColumn<Row>, row: Row, value: CellValue): string {
  if (column.words) return column.words(row, value)
  return value === null || value === "" ? (column.noneLabel ?? "–") : String(value)
}

export default function EditMode<Row extends { id: string }>({ store, rows, columns, edit, rules, editing, refused, setRefused, waiting, onWaitingDone }: EditModeProps<Row>) {
  const router = useRouter()
  const drafts = useDrafts(store)
  const count = countDrafts(drafts)
  const [dialog, setDialog] = useState<"check" | "discard" | null>(null)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  // A save's answer waits for the rows read again, so a refused cell changed again starts from the colleague's value.
  const [landed, setLanded] = useState<(Landed & { stay: boolean; after: (() => void) | null }) | null>(null)
  const [refreshing, startRefresh] = useTransition()
  // What each change's line adds in the Save check, read as it opens.
  const [notes, setNotes] = useState<((edited: EditedRow<Row>, key: string) => ChangeNote) | null>(null)
  const { leaving, leave, keepEditing } = useLeaveGuard(count > 0)
  // What runs once a Save from the leave question has saved every change.
  const [after, setAfter] = useState<(() => void) | null>(null)

  const rowOf = (id: string) => rows.find((row) => row.id === id)
  const wrong = wrongCells(drafts, rowOf, columns, edit)
  const wrongCount = wrong.filter((cell) => !cell.refused).length
  const refusedCount = wrong.filter((cell) => cell.refused).length

  // What a save would send. A cell the last save refused waits until it is changed again.
  const sendable: EditedRow<Row>[] = Object.entries(drafts).flatMap(([id, cells]) => {
    const row = rowOf(id)
    const changes = Object.fromEntries(Object.entries(cells).filter(([key]) => !refused[id]?.[key]))
    return row && Object.keys(changes).length > 0 ? [{ row, changes }] : []
  })

  // The check closes once nothing in it is left to save, such as when the last row it waited on left the list.
  if (dialog === "check" && !saving && landed === null && sendable.length === 0) {
    setDialog(null)
    setAfter(null)
  }

  const asking = waiting !== null || leaving !== null
  const close = () => {
    keepEditing()
    onWaitingDone()
  }
  // What the question waits on: a link, Back or another list (the leave guard's), or the pencil.
  const pending = (): (() => void) | null => {
    if (leaving !== null) {
      const to = leaving
      return () => leave(to)
    }
    return waiting
  }

  const discardAll = () => {
    store.clear()
    setRefused(() => ({}))
  }

  // Save changes: what else each change does is read first, then the check opens.
  const openCheck = async () => {
    if (wrongCount > 0 || sendable.length === 0) return
    if (rules.beforeCheck) {
      setChecking(true)
      const read = await rules.beforeCheck(sendable)
      setChecking(false)
      if (!read) return setAfter(null)
      setNotes(() => read)
    }
    setDialog("check")
  }

  const checkRows: SaveCheckRow[] = sendable.map((edited) => ({
    id: edited.row.id,
    ...rules.named(edited.row),
    changes: columns
      .filter((column) => column.key in edited.changes)
      .map((column) => ({
        label: column.label,
        from: shownValue(column, edited.row, edited.changes[column.key].from),
        to: shownValue(column, edited.row, edited.changes[column.key].to),
        ...notes?.(edited, column.key),
      })),
  }))

  // With a reason typed, a save that failed for a moment leaves the check open with it, to press Save again.
  const save = async (reason: string | null) => {
    const next = after
    const closeCheck = () => {
      setDialog(null)
      setAfter(null)
    }
    if (sendable.length === 0) return closeCheck()
    setSaving(true)
    const outcome = await orLost<SaveAnswer | { ok: false; reason: "lost" }>(() => rules.save(sendable, reason), { ok: false, reason: "lost" })
    setSaving(false)
    if (!outcome.ok) {
      if (reason === null) closeCheck()
      toast(NOT_SAVED[outcome.reason], { tone: "bad" })
      return
    }
    // The rows read again: the saved values, a colleague's, and what the page works out from them. The check stays open until they are in.
    const landing = landSave(sendable, outcome.rows)
    setLanded({ ...landing, stay: reason !== null && landing.left > 0, after: next })
    startRefresh(() => router.refresh())
  }

  useEffect(() => {
    if (!landed || refreshing) return
    for (const { id, key } of landed.drop) store.drop(id, key)
    for (const id of landed.gone) store.drop(id)
    // So do the changes of a row that left the list as it was read again.
    for (const id of Object.keys(store.get())) if (!rows.some((row) => row.id === id)) store.drop(id)
    /* eslint-disable react-hooks/set-state-in-effect -- the save's answer, once the rows it changed are read again */
    setLanded(null)
    if (!landed.stay) {
      setDialog(null)
      setAfter(null)
    }
    setRefused((now) => {
      const next = { ...now }
      for (const [id, cells] of Object.entries(landed.refused)) next[id] = { ...next[id], ...cells }
      return next
    })
    /* eslint-enable react-hooks/set-state-in-effect */
    toast(landed.toast, { tone: landed.tone })
    // What waited goes on only when nothing is left, so the leave guard lets it go.
    if (landed.after && store.count() === 0) landed.after()
  }, [landed, refreshing, store, setRefused, rows])

  return (
    <>
      {editing && (
        <TableSaveBar
          count={count}
          wrong={wrongCount}
          refused={refusedCount}
          saving={checking || saving || landed !== null}
          onDiscard={() => setDialog("discard")}
          onSave={() => void openCheck()}
        />
      )}
      <SaveCheck
        open={dialog === "check"}
        rows={checkRows}
        saving={saving || landed !== null}
        reasonMin={rules.reason?.min}
        reasonMax={rules.reason?.max}
        onSave={(reason) => void save(reason)}
        onBack={() => {
          setDialog(null)
          setAfter(null)
        }}
      />
      <ConfirmPopup
        open={dialog === "discard"}
        title={discardTitle(count)}
        actions={[
          {
            label: "Discard",
            onClick: () => {
              setDialog(null)
              discardAll()
              toast("Changes discarded.", { tone: "info" })
            },
          },
          { label: "Keep editing", onClick: () => setDialog(null) },
        ]}
        onCancel={() => setDialog(null)}
      />
      <ConfirmPopup
        open={asking && dialog === null && !saving}
        title={leaveTitle(count)}
        actions={[
          {
            label: "Save",
            onClick: () => {
              // Wrong cells, or only refused ones: back to the table to see them; what waited is let go.
              if (wrongCount > 0 || sendable.length === 0) return close()
              const next = pending()
              setAfter(() => next)
              close()
              void openCheck()
            },
          },
          {
            label: "Discard",
            onClick: () => {
              const next = pending()
              onWaitingDone()
              // The guard's leave first, so it goes without asking again; then the changes go.
              next?.()
              discardAll()
            },
          },
          { label: "Keep editing", onClick: close },
        ]}
        onCancel={close}
      />
    </>
  )
}
