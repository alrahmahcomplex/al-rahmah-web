"use client"

import { useEffect, useState } from "react"

import type { AuditCursor } from "@/lib/services/system-audit"

import { windowKey, type AuditBoardRow, type AuditWindow } from "./board"
import { chunkHref } from "./chunk-address"
import type { AuditChunk } from "./rows"

type Loaded = {
  rows: AuditBoardRow[]
  // How many entries the window holds.
  total: number
  next: AuditCursor | null
  failed: boolean
}

export type FirstChunk = { window: string; chunk: AuditChunk }

const NONE: readonly AuditBoardRow[] = []

async function readChunk(window: AuditWindow, before: AuditCursor | null, signal: AbortSignal): Promise<AuditChunk> {
  const response = await fetch(chunkHref(window, before), { signal, cache: "no-store" })
  if (!response.ok) throw new Error(`The audit answered ${response.status}`)
  return (await response.json()) as AuditChunk
}

/**
 * The entries of the window on show. The server gives the first ones; the
 * browser reads the rest, one chunk after another, and any other window the
 * search or the Date filter asks for. Each window read is kept until the page
 * is left. `total` is null until the window's first answer.
 */
export function useAuditRows(window: AuditWindow, first: FirstChunk): { rows: readonly AuditBoardRow[]; total: number | null; loading: boolean; failed: boolean } {
  const start = (): Record<string, Loaded> => ({ [first.window]: { ...first.chunk, failed: false } })
  const [held, setHeld] = useState(start)
  // The server read the page again: its answer replaces what was kept.
  const [seen, setSeen] = useState(first)
  if (seen !== first) {
    setSeen(first)
    setHeld(start())
  }

  const key = windowKey(window)
  const loaded = held[key]
  const loading = !loaded || (loaded.next !== null && !loaded.failed)

  useEffect(() => {
    if (!loading) return
    const stop = new AbortController()
    readChunk(window, loaded?.next ?? null, stop.signal).then(
      (chunk) => {
        if (stop.signal.aborted) return
        setHeld((now) => {
          const before = now[key]
          const have = new Set(before?.rows.map((row) => row.id))
          return {
            ...now,
            [key]: { rows: [...(before?.rows ?? []), ...chunk.rows.filter((row) => !have.has(row.id))], total: before?.total ?? chunk.total, next: chunk.next, failed: false },
          }
        })
      },
      () => {
        if (stop.signal.aborted) return
        setHeld((now) => ({ ...now, [key]: { ...(now[key] ?? { rows: [], total: 0, next: null }), failed: true } }))
      },
    )
    return () => stop.abort()
    // The window is its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loaded, loading])

  return { rows: loaded?.rows ?? NONE, total: loaded ? loaded.total : null, loading, failed: loaded?.failed ?? false }
}
