"use client"

import { useMemo, useSyncExternalStore } from "react"

import { parseView, writeView, type TableView, type ViewColumn } from "@/lib/table-board"

import { clearedSidebarCookie, listViewCookie, readCookie, sidebarCookie } from "./shell/cookies"

// Told when a table saves a table's view in its cookie.
const viewSaved = new Set<() => void>()
const onViewSaved = (listener: () => void) => {
  viewSaved.add(listener)
  return () => {
    viewSaved.delete(listener)
  }
}

/**
 * A standard table's view as this computer last left it: the columns hidden
 * in Change view, their order, their widths and the rows' height (spec #794,
 * #811). One cookie per table, holding only what differs from the defaults.
 * `saved` is the cookie's value the page read for the first paint, so the
 * server draws the same columns. `remember(view)` stores the view, or clears
 * the cookie when it is the default again.
 */
export function useRememberedView(table: string, columns: readonly ViewColumn[], saved: string | undefined): [TableView, (view: TableView) => void] {
  const name = listViewCookie(table)
  const value = useSyncExternalStore(
    onViewSaved,
    () => readCookie(document.cookie, name) ?? "",
    () => saved ?? "",
  )
  const view = useMemo(() => parseView(value, columns), [value, columns])
  const remember = (next: TableView) => {
    const written = writeView(next, columns)
    document.cookie = written === null ? clearedSidebarCookie(name) : sidebarCookie(name, written)
    viewSaved.forEach((listener) => listener())
  }
  return [view, remember]
}
