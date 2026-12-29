"use client"

import dynamic from "next/dynamic"
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import { createDraftStore, useWideScreen, type Draft, type DraftChange, type DraftStore, type RowDrafts, type StandardColumn, type TableEditing } from "@/components/kit"

import type { EditModeProps } from "./table-edit-mode"
import type { Refusal, Refused, TableEditRules } from "./table-edits"

// Edit mode's own code loads when the pencil is first pressed, or when changes wait from before a reload.
const EditMode = dynamic(() => import("./table-edit-mode"), { ssr: false }) as unknown as <Row extends { id: string }>(props: EditModeProps<Row>) => ReactNode

const NONE_REFUSED: Refused = {}

/** Whether a column's changes wait as drafts: the person may change it, and it has no sheet of its own that saves at once. */
const drafts = <Row,>(column: StandardColumn<Row> | undefined) => !!column?.editable && typeof column.editor !== "function"

/**
 * The store as the table writes to it. Changing a refused cell drops its
 * change, works out what the new one brings, then sets them all: `held` still
 * gives the dropped change until that set, and never after it. Save, Discard
 * and the rest write to the store itself, so nothing they drop is kept.
 */
function tableStore(store: DraftStore): { store: DraftStore; held: (id: string, key: string) => Draft | undefined } {
  let dropped: { id: string; key: string; draft: Draft } | null = null
  return {
    store: {
      ...store,
      drop: (id, key) => {
        const draft = key === undefined ? undefined : store.row(id)?.[key]
        dropped = key !== undefined && draft ? { id, key, draft } : null
        store.drop(id, key)
      },
      set: (changes) => {
        dropped = null
        store.set(changes)
      },
    },
    held: (id, key) => store.row(id)?.[key] ?? (dropped?.id === id && dropped.key === key ? dropped.draft : undefined),
  }
}

// The drafted rows' ids, as one string, so the board draws again only when a row gains or loses its first change.
function useDraftedIds(store: DraftStore): ReadonlySet<string> {
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store])
  const ids = useSyncExternalStore(
    subscribe,
    () => Object.keys(store.get()).join(","),
    () => "",
  )
  return useMemo(() => new Set(ids ? ids.split(",") : []), [ids])
}

export type TableEdits<Row> = {
  /** Whether the person can change something here, on a screen wide enough: show the pencil. */
  canEdit: boolean
  editing: boolean
  /** The EditTableButton's props. */
  pencil: { on: boolean; onChange: (on: boolean) => void }
  /** For `useTableList`: a row with changes stays in the list whatever the filters say. */
  keep: (row: Row) => boolean
  /** For the StandardTable. */
  tableProps: { editing: boolean; edit: TableEditing<Row> }
  /** The Save bar, the Save check and the questions. Goes right under the tools row. */
  panel: ReactNode
  /** Turns edit mode on and puts a file's changes in the table, for Save to check. */
  put: (changes: readonly DraftChange[]) => void
  /** A row's changes not saved yet. The same function until the list changes. */
  draftsOf: (id: string) => RowDrafts | undefined
}

/**
 * Edit mode on a table page (#799, lifted from Interviews for #820): the
 * draft store, the pencil and its question, and the Save flow. Laptops only,
 * for staff who may change a column. The page gives its columns, its rules
 * and its save (table-edits.ts), and places what comes back.
 *
 * `storageKey` names the list the rows are of, such as
 * "drafts:interviews:2027": each list keeps its own changes in this tab. It
 * must come with the rows, from the server, never from the address alone: a
 * change to a row that isn't in `rows` is let go. `columns` are every column,
 * memoised, before Change view hides any.
 */
export function useTableEdits<Row extends { id: string }>({
  storageKey,
  rows,
  columns,
  rules,
  onStart,
}: {
  storageKey: string
  rows: readonly Row[]
  columns: readonly StandardColumn<Row>[]
  rules: TableEditRules<Row>
  /** As the pencil turns on: the page closes its side sheet and clears its ticks. */
  onStart?: () => void
}): TableEdits<Row> {
  const wide = useWideScreen()
  const canEditAny = columns.some((column) => column.editable)
  const store = useMemo(() => createDraftStore({ storageKey }), [storageKey])
  const table = useMemo(() => tableStore(store), [store])
  const drafted = useDraftedIds(store)
  const [editingOn, setEditingOn] = useState(false)
  const editing = editingOn && wide && canEditAny
  // The refused cells are one list's, as its changes are.
  const [marks, setMarks] = useState<{ store: DraftStore; cells: Refused }>({ store, cells: NONE_REFUSED })
  const refused = marks.store === store ? marks.cells : NONE_REFUSED
  const setRefused = useCallback((next: (now: Refused) => Refused) => setMarks((now) => ({ store, cells: next(now.store === store ? now.cells : NONE_REFUSED) })), [store])
  const refusedWhy = useMemo(
    () => Object.fromEntries(Object.entries(refused).map(([id, cells]) => [id, Object.fromEntries(Object.entries(cells).map(([key, cell]) => [key, cell.why]))])),
    [refused],
  )
  const [waiting, setWaiting] = useState<(() => void) | null>(null)

  // Changes kept from before a reload come back with edit mode on. A change to a row no longer
  // on the list, or to a column the person may no longer change, is let go.
  const [restored, setRestored] = useState<DraftStore | null>(null)
  useEffect(() => {
    if (restored === store || !wide) return
    /* eslint-disable react-hooks/set-state-in-effect -- reading the tab's storage after hydration */
    setRestored(store)
    for (const [id, cells] of Object.entries(store.get())) {
      if (!rows.some((row) => row.id === id)) store.drop(id)
      else for (const key of Object.keys(cells)) if (!drafts(columns.find((column) => column.key === key))) store.drop(id, key)
    }
    if (store.count() > 0 && canEditAny) setEditingOn(true)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [restored, wide, store, rows, columns, canEditAny])

  // A row that leaves the list as it is read again (moved to a school out of sight, or deleted) takes its changes with it.
  useEffect(() => {
    for (const id of Object.keys(store.get())) if (!rows.some((row) => row.id === id)) store.drop(id)
  }, [store, rows])

  const setEditing = (on: boolean) => {
    if (on) {
      onStart?.()
      setEditingOn(true)
    } else if (store.count() > 0) setWaiting(() => () => setEditingOn(false))
    else {
      setRefused(() => NONE_REFUSED)
      setEditingOn(false)
    }
  }

  // Changing a refused cell again sends it again, with the cells refused only because it was; a cell refused on its own waits until it is changed too.
  const onEdit = (id: string, key: string) => {
    const cells = refused[id]
    if (!cells) return
    const together = rules.together ?? []
    const partners = together.includes(key) ? together.filter((each) => each !== key && cells[each]?.partner) : []
    const clear = [key, ...partners].filter((each) => each in cells)
    if (clear.length === 0) return
    // A partner the colleague saved with the same value has nothing left to send.
    const row = rows.find((each) => each.id === id)
    const waits = store.row(id)
    for (const each of partners) {
      const column = columns.find((one) => one.key === each)
      if (row && column && waits?.[each] && waits[each].to === column.value(row)) store.drop(id, each)
    }
    setRefused((now) => {
      if (!now[id]) return now
      const next: Record<string, Refusal> = { ...now[id] }
      for (const each of clear) delete next[each]
      return { ...now, [id]: next }
    })
  }

  // A file's changes wait in the table as typed ones do. A cell the last save refused starts again from the value saved now.
  const put = (changes: readonly DraftChange[]) => {
    setEditing(true)
    for (const { id, key } of changes) {
      if (!refused[id]?.[key]) continue
      store.drop(id, key)
      onEdit(id, key)
    }
    store.set(changes)
  }

  const afterEdit: TableEditing<Row>["afterEdit"] = (row, key, to, get) => {
    const held = (each: string) => {
      const saved = columns.find((column) => column.key === each)?.value(row) ?? null
      return table.held(row.id, each) ?? { from: saved, to: saved }
    }
    return rules.afterEdit?.(row, key, to, get, held) ?? []
  }
  const edit: TableEditing<Row> = { store: table.store, check: rules.check, afterEdit, refused: refusedWhy, onEdit, columns }
  const draftsOf = useCallback((id: string) => store.row(id), [store])
  const keep = useCallback((row: Row) => drafted.has(row.id), [drafted])

  return {
    canEdit: canEditAny && wide,
    editing,
    pencil: { on: editing, onChange: setEditing },
    keep,
    tableProps: { editing, edit },
    panel: (editing || drafted.size > 0) && (
      <EditMode store={store} rows={rows} columns={columns} edit={edit} rules={rules} editing={editing} refused={refused} setRefused={setRefused} waiting={waiting} onWaitingDone={() => setWaiting(null)} />
    ),
    put,
    draftsOf,
  }
}
