"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import {
  ConfirmPopup,
  countDrafts,
  type DraftStore,
  SaveCheck,
  type SaveCheckRow,
  type StandardColumn,
  TableSaveBar,
  type TableEditing,
  toast,
  useDrafts,
  useLeaveGuard,
  wrongCells,
} from "@/components/kit"
import { orLost } from "@/lib/save"
import type { LeadClass, StudentGender } from "@/lib/services/leads"

import { NameSheet } from "../student-name/name-sheet"
import type { BoardRow, ColumnKey } from "./board"
import { readNameDetails, readSaveCheck, saveInterviewCells, type CellSaveRow, type CheckRead, type NameDetails, type SaveCellsOutcome } from "./edit-actions"
import { changeWarning, columnLabel, discardTitle, goneText, leaveTitle, refusalText, rowRefusalText, savedText, shownValue } from "./edit-words"
import { cellChanges, CELL_FIELDS, columnOfField } from "./rules"

// The Interviews table's edit mode (#799, prototype v10), loaded when the
// pencil is first pressed or when changes wait from before a reload: the Save
// bar under the toolbar, the Save check, Discard and leaving with changes,
// and the Student cell's name sheet. The changes wait in the table's draft
// store, kept in the tab's session storage, until they are saved.

// Why the last save refused a cell. `partner`: refused only because a cell saved with it was.
export type Refusal = { text: string; partner?: true }
export type Refused = Readonly<Record<string, Readonly<Record<string, Refusal>>>>

// What a save did, applied once the page has read its rows again.
type Landed = {
  drop: { id: string; key: string }[]
  gone: string[]
  marks: Record<string, Record<string, Refusal>>
  toast: string
  tone: "info" | "good"
  after: (() => void) | null
}

const NOT_SAVED: Record<Exclude<SaveCellsOutcome, { ok: true }>["reason"] | "lost", string> = {
  not_read: "Some details could not be read. Reload the page and try again.",
  forbidden: "Your role can’t make these changes.",
  signed_out: "Your sign-in ran out. Sign in again, then save. Your changes are kept.",
  unavailable: "The changes could not be saved. Your changes are kept. Try again in a moment.",
  lost: "The changes could not be confirmed. Your changes are kept. Check your connection and save again.",
}

export type EditModeProps = {
  store: DraftStore
  rows: readonly BoardRow[]
  columns: readonly StandardColumn<BoardRow>[]
  edit: TableEditing<BoardRow>
  editing: boolean
  refused: Refused
  setRefused: (next: (now: Refused) => Refused) => void
  // Turning off the pencil with changes waiting: asks Save, Discard or Keep editing. Another year asks the same through the leave guard.
  waiting: (() => void) | null
  onWaitingDone: () => void
  // The row whose Student cell was pressed, for the name sheet.
  nameRow: BoardRow | null
  onNameClose: () => void
}

export default function EditMode({ store, rows, columns, edit, editing, refused, setRefused, waiting, onWaitingDone, nameRow, onNameClose }: EditModeProps) {
  const router = useRouter()
  const drafts = useDrafts(store)
  const count = countDrafts(drafts)
  const [dialog, setDialog] = useState<"check" | "discard" | null>(null)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  // A save's answer waits for the rows read again, so a refused cell changed again starts from the colleague's value.
  const [landed, setLanded] = useState<Landed | null>(null)
  const [refreshing, startRefresh] = useTransition()
  const [reads, setReads] = useState<ReadonlyMap<string, CheckRead>>(new Map())
  const { leaving, leave, keepEditing } = useLeaveGuard(count > 0)
  // What runs once a Save from the leave question has saved every change.
  const [after, setAfter] = useState<(() => void) | null>(null)

  const rowOf = (id: string) => rows.find((row) => row.id === id)
  const wrong = wrongCells(drafts, rowOf, columns, edit)
  const wrongCount = wrong.filter((cell) => !cell.refused).length
  const refusedCount = wrong.filter((cell) => cell.refused).length

  // A cell the last save refused waits until it is changed again.
  const sendable = (id: string) => {
    const skip = new Set(Object.keys(refused[id] ?? {}))
    return Object.keys(drafts[id] ?? {}).filter((key) => !skip.has(key) && CELL_FIELDS[key as ColumnKey])
  }
  const sendableCount = Object.keys(drafts).reduce((n, id) => n + (rowOf(id) ? sendable(id).length : 0), 0)

  const asking = waiting !== null || leaving !== null
  const close = () => {
    keepEditing()
    onWaitingDone()
  }
  // What the question waits on: a link, Back or another year (the leave guard's), or the pencil.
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
    if (wrongCount > 0 || sendableCount === 0) return
    setChecking(true)
    const asks = Object.keys(drafts).flatMap((id) => {
      const row = rowOf(id)
      const keys = sendable(id)
      if (!row || !keys.some((key) => key === "class" || key === "boarding" || key === "gender")) return []
      const to = (key: string) => (keys.includes(key) ? drafts[id][key].to : null)
      return [
        {
          rowId: id,
          leadId: row.leadId,
          className: to("class") as LeadClass | null,
          dayOrBoarding: to("boarding") as string | null,
          seat: keys.includes("class") || keys.includes("gender"),
          gender: (to("gender") as StudentGender | null) ?? row.gender,
        },
      ]
    })
    const answer = asks.length ? await orLost(() => readSaveCheck(asks), null) : []
    setReads(new Map((answer ?? []).map((read) => [read.rowId, read])))
    setChecking(false)
    setDialog("check")
  }

  const checkRows: SaveCheckRow[] = Object.keys(drafts).flatMap((id) => {
    const row = rowOf(id)
    const keys = row ? sendable(id) : []
    if (!row || keys.length === 0) return []
    const drafted = new Set(keys)
    const order = columns.map((column) => column.key).filter((key) => drafted.has(key))
    return [
      {
        id,
        name: row.studentName,
        note: `S/N ${row.serialNumber}`,
        changes: order.map((key) => {
          const draft = drafts[id][key]
          return {
            label: columnLabel(key as ColumnKey),
            from: shownValue(key as ColumnKey, draft.from),
            to: shownValue(key as ColumnKey, draft.to),
            warn: changeWarning(row, key as ColumnKey, draft.to, { read: reads.get(id), drafted }) ?? undefined,
          }
        }),
      },
    ]
  })

  const save = async () => {
    const batch: CellSaveRow[] = Object.keys(drafts).flatMap((id) => {
      const row = rowOf(id)
      if (!row) return []
      const changes = cellChanges(drafts[id], new Set(Object.keys(refused[id] ?? {})))
      return changes.length ? [{ rowId: id, leadId: row.leadId, interviewId: row.id, changes }] : []
    })
    const next = after
    setAfter(null)
    if (batch.length === 0) return setDialog(null)
    setSaving(true)
    const outcome = await orLost<SaveCellsOutcome | { ok: false; reason: "lost" }>(() => saveInterviewCells(batch), { ok: false, reason: "lost" })
    setSaving(false)
    if (!outcome.ok) {
      setDialog(null)
      toast(NOT_SAVED[outcome.reason], { tone: "bad" })
      return
    }

    let saved = 0
    let refusedNow = 0
    let left = 0
    const drop: Landed["drop"] = []
    const gone: string[] = []
    const words: string[] = []
    const marks: Landed["marks"] = {}
    for (const answer of outcome.rows) {
      const sent = batch.find((row) => row.rowId === answer.rowId)!
      if (answer.status === "not_tried") {
        left += sent.changes.length
        continue
      }
      if (answer.status === "refused") {
        refusedNow += sent.changes.length
        // Moved out of sight or gone: the row leaves the list, and its changes with it.
        if (answer.reason === "no_access" || answer.reason === "not_found") {
          gone.push(answer.rowId)
          words.push(goneText(rowOf(answer.rowId)?.studentName ?? "", answer.reason))
          continue
        }
        const text = rowRefusalText(answer.reason)
        for (const change of sent.changes) (marks[answer.rowId] ??= {})[columnOfField(change.field)] = { text }
        continue
      }
      for (const cell of answer.cells) {
        const key = columnOfField(cell.field)
        if (cell.outcome === "saved") {
          drop.push({ id: answer.rowId, key })
          saved += 1
        } else if (cell.code === "failed") {
          // A moment's failure: the change stays to save again.
          left += 1
        } else {
          ;(marks[answer.rowId] ??= {})[key] = cell.code === "partner_refused" ? { text: refusalText(cell, answer.cells), partner: true } : { text: refusalText(cell, answer.cells) }
          refusedNow += 1
        }
      }
    }
    // The rows read again: the saved values, a colleague's, and the Result sent column. The check stays open until they are in.
    setLanded({
      drop,
      gone,
      marks,
      toast: [savedText({ saved, refused: refusedNow, left }), ...words].join(" "),
      tone: refusedNow || left ? "info" : "good",
      after: next,
    })
    startRefresh(() => router.refresh())
  }

  useEffect(() => {
    if (!landed || refreshing) return
    for (const { id, key } of landed.drop) store.drop(id, key)
    for (const id of landed.gone) store.drop(id)
    /* eslint-disable react-hooks/set-state-in-effect -- the save's answer, once the rows it changed are read again */
    setLanded(null)
    setDialog(null)
    setRefused((now) => {
      const next: Record<string, Record<string, Refusal>> = {}
      for (const [id, cells] of Object.entries(now)) next[id] = { ...cells }
      for (const [id, cells] of Object.entries(landed.marks)) next[id] = { ...(next[id] ?? {}), ...cells }
      return next
    })
    /* eslint-enable react-hooks/set-state-in-effect */
    toast(landed.toast, { tone: landed.tone })
    // What waited goes on only when nothing is left, so the leave guard lets it go.
    if (landed.after && store.count() === 0) landed.after()
  }, [landed, refreshing, store, setRefused])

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
        onSave={() => void save()}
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
              if (wrongCount > 0 || sendableCount === 0) return close()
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
      {nameRow && <NameHost key={nameRow.id} row={nameRow} onClose={onNameClose} />}
    </>
  )
}

/**
 * The Student cell's name sheet (#797): the father's name and last-name
 * choice are read as it opens, for this student only. It saves at once,
 * never as a draft; focus goes back to the cell when it closes.
 */
function NameHost({ row, onClose }: { row: BoardRow; onClose: () => void }) {
  const [details, setDetails] = useState<Extract<NameDetails, { ok: true }> | null>(null)
  const [open, setOpen] = useState(true)
  useEffect(() => {
    let live = true
    void orLost(() => readNameDetails(row.leadId), { ok: false, message: "The name could not be loaded. Check your connection and try again." } as NameDetails).then((read) => {
      if (!live) return
      if (read.ok) setDetails(read)
      else {
        toast(read.message, { tone: "bad" })
        onClose()
      }
    })
    return () => {
      live = false
    }
  }, [row.leadId, onClose])

  if (!details) return null
  return (
    <NameSheet
      leadId={row.leadId}
      studentName={row.studentName}
      father={details.father}
      lastNameFrom={details.lastNameFrom}
      open={open}
      onOpenChange={(next) => {
        if (next) return
        setOpen(false)
        onClose()
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr[data-row="${CSS.escape(row.id)}"] [data-cell="student"]`)?.focus())
      }}
    />
  )
}
