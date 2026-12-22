"use client"

import { useCallback, useSyncExternalStore } from "react"

import type { CellValue } from "@/lib/table-board"

// The standard table's changes not saved yet (spec #794): each changed cell's
// value before (`from`) and now (`to`). A small store outside React, so only
// the changed cells and the Save bar draw again when a cell changes, not the
// whole table. With a `storageKey` it is kept in the tab's session storage, so
// a reload or Back keeps the changes until they are saved or discarded.

export type Draft = { from: CellValue; to: CellValue }
export type RowDrafts = Readonly<Record<string, Draft>>
export type Drafts = Readonly<Record<string, RowDrafts>>
export type DraftChange = {
  id: string
  key: string
  from: CellValue
  to: CellValue
}

type SessionStore = Pick<Storage, "getItem" | "setItem" | "removeItem">

export type DraftStore = {
  /** Every row's changes, by row id then column key. The same object until something changes. */
  get(): Drafts
  /** One row's changes, or undefined. */
  row(id: string): RowDrafts | undefined
  /** How many cells are changed. */
  count(): number
  /** Changes cells: a value back to its `from` is no longer a change. A cell already changed keeps its first `from`. */
  set(changes: DraftChange | readonly DraftChange[]): void
  /** Takes away one cell's change, or a whole row's. */
  drop(id: string, key?: string): void
  /** Takes away every change, after a save or Discard. */
  clear(): void
  subscribe(listener: () => void): () => void
}

const EMPTY: Drafts = Object.freeze({})
const VERSION = 1
const MOST_ROWS = 2000

const isValue = (value: unknown): value is CellValue => value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value))

/** How many cells are changed. Count the drafts useDrafts gives, so the first render matches the server's. */
export function countDrafts(drafts: Drafts): number {
  let n = 0
  for (const cells of Object.values(drafts)) n += Object.keys(cells).length
  return n
}

/** The changes kept in session storage, or nothing when they are missing, from another version or unreadable. */
export function readDrafts(raw: string | null): Drafts {
  if (!raw) return EMPTY
  try {
    const kept = JSON.parse(raw) as unknown
    if (!kept || typeof kept !== "object" || (kept as { v?: unknown }).v !== VERSION) return EMPTY
    const rows = (kept as { rows?: unknown }).rows
    if (!rows || typeof rows !== "object") return EMPTY
    const out: Record<string, Record<string, Draft>> = {}
    for (const [id, cells] of Object.entries(rows).slice(0, MOST_ROWS)) {
      if (!cells || typeof cells !== "object") continue
      for (const [key, draft] of Object.entries(cells)) {
        const { from, to } = (draft ?? {}) as { from?: unknown; to?: unknown }
        if (!isValue(from) || !isValue(to) || from === to) continue
        ;(out[id] ??= {})[key] = { from, to }
      }
    }
    return Object.keys(out).length ? out : EMPTY
  } catch {
    return EMPTY
  }
}

function sessionStore(): SessionStore | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage
  } catch {
    return null
  }
}

/**
 * A table's draft store. `storageKey` keeps the changes in the tab's session
 * storage (name it after the table and its year, such as
 * "drafts:interviews:2027"); `storage` replaces session storage in tests.
 */
export function createDraftStore({ storageKey, storage }: { storageKey?: string; storage?: SessionStore | null } = {}): DraftStore {
  const store = storage === undefined ? sessionStore() : storage
  let drafts: Drafts = EMPTY
  let loaded = false
  const listeners = new Set<() => void>()

  const load = () => {
    if (loaded) return
    loaded = true
    if (!storageKey || !store) return
    try {
      drafts = readDrafts(store.getItem(storageKey))
    } catch {
      drafts = EMPTY
    }
  }
  const save = () => {
    if (!storageKey || !store) return
    try {
      if (drafts === EMPTY) store.removeItem(storageKey)
      else store.setItem(storageKey, JSON.stringify({ v: VERSION, rows: drafts }))
    } catch {
      // Storage full or blocked: the changes stay on this page only.
    }
  }
  const commit = (next: Record<string, Record<string, Draft>>) => {
    drafts = Object.keys(next).length ? next : EMPTY
    save()
    listeners.forEach((listener) => listener())
  }

  return {
    get() {
      load()
      return drafts
    },
    row(id) {
      load()
      return drafts[id]
    },
    count() {
      load()
      return countDrafts(drafts)
    },
    set(changes) {
      load()
      const list = Array.isArray(changes) ? changes : [changes as DraftChange]
      const next: Record<string, Record<string, Draft>> = { ...drafts }
      let changed = false
      for (const { id, key, from, to } of list) {
        const cells = { ...(next[id] ?? {}) }
        // The saved value is the first change's `from`, even when it is null.
        const first = key in cells ? cells[key].from : from
        if (first === to) {
          if (!(key in cells)) continue
          delete cells[key]
        } else {
          if (cells[key]?.to === to && cells[key]?.from === first) continue
          cells[key] = { from: first, to }
        }
        changed = true
        if (Object.keys(cells).length) next[id] = cells
        else delete next[id]
      }
      if (changed) commit(next)
    },
    drop(id, key) {
      load()
      if (!drafts[id] || (key !== undefined && !(key in drafts[id]))) return
      const next: Record<string, Record<string, Draft>> = { ...drafts }
      if (key === undefined) delete next[id]
      else {
        const cells = { ...next[id] }
        delete cells[key]
        if (Object.keys(cells).length) next[id] = cells
        else delete next[id]
      }
      commit(next)
    },
    clear() {
      load()
      if (drafts !== EMPTY) commit({})
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const noDrafts = () => EMPTY

/** Every change in the store; draws again when any cell changes. For the Save bar and the Save check. */
export function useDrafts(store: DraftStore | null): Drafts {
  const subscribe = useCallback((listener: () => void) => store?.subscribe(listener) ?? (() => {}), [store])
  return useSyncExternalStore(subscribe, store ? store.get : noDrafts, noDrafts)
}

/** One row's changes; draws again only when that row's change. For a table row. */
export function useRowDrafts(store: DraftStore | null, id: string): RowDrafts | undefined {
  const subscribe = useCallback((listener: () => void) => store?.subscribe(listener) ?? (() => {}), [store])
  return useSyncExternalStore(
    subscribe,
    () => store?.row(id),
    () => undefined,
  )
}
