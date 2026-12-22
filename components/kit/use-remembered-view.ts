"use client"

import { useMemo, useSyncExternalStore } from "react"

import { parseView, writeView, type ViewColumn } from "@/lib/table-board"

import { clearedSidebarCookie, listViewCookie, readCookie, sidebarCookie } from "./shell/cookies"

// Told when a Change view saves a table's view in its cookie.
const viewSaved = new Set<() => void>()
const onViewSaved = (listener: () => void) => {
  viewSaved.add(listener)
  return () => {
    viewSaved.delete(listener)
  }
}

/**
 * The columns a standard table hides, as this computer last left them in its
 * Change view (spec #794): one cookie per table, holding only what differs
 * from the defaults. `saved` is the cookie's value the page read for the first
 * paint, so the server draws the same columns. `remember(hidden)` stores the
 * view, or clears the cookie when it is the default again.
 */
export function useRememberedView(
  table: string,
  columns: readonly ViewColumn[],
  saved: string | undefined,
): [Set<string>, (hidden: ReadonlySet<string>) => void] {
  const name = listViewCookie(table)
  const value = useSyncExternalStore(
    onViewSaved,
    () => readCookie(document.cookie, name) ?? "",
    () => saved ?? "",
  )
  const hidden = useMemo(() => parseView(value, columns), [value, columns])
  const remember = (next: ReadonlySet<string>) => {
    const written = writeView(next, columns)
    document.cookie = written === null ? clearedSidebarCookie(name) : sidebarCookie(name, written)
    viewSaved.forEach((listener) => listener())
  }
  return [hidden, remember]
}
