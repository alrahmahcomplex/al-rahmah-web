"use client"

import { useSyncExternalStore } from "react"

import { LIST_ROWS_COOKIE, readCookie, sidebarCookie } from "@/app/staff/shell-cookies"

import { parseRows, type RowsPerPage } from "./rows"

// Told when a Rows chip saves a new rows per page in its cookie.
const rowsSaved = new Set<() => void>()
const onRowsSaved = (listener: () => void) => {
  rowsSaved.add(listener)
  return () => {
    rowsSaved.delete(listener)
  }
}

/**
 * Rows per page as this computer last picked it in a list's Rows chip, kept
 * in a cookie so the next visit starts there (kit inventory #508, step 4).
 * `savedRows` is what the page read from the cookie for the first paint.
 *
 * `remember(next, show)` stores the pick, runs `show` to move the list to it,
 * then tells the lists on the page to read the cookie again.
 */
export function useRememberedRows(savedRows: RowsPerPage): [RowsPerPage, (next: RowsPerPage, show: () => void) => void] {
  const rows = useSyncExternalStore(onRowsSaved, () => parseRows(readCookie(document.cookie, LIST_ROWS_COOKIE)) ?? savedRows, () => savedRows)
  const remember = (next: RowsPerPage, show: () => void) => {
    document.cookie = sidebarCookie(LIST_ROWS_COOKIE, String(next))
    show()
    rowsSaved.forEach((listener) => listener())
  }
  return [rows, remember]
}
