// How many rows a page of a long list may show, as the Rows chip offers them
// (prototype XmeNSdGyrZk4HWkgc7nJnW v12). Plain values, no "use client", so a
// server page and a list's own logic can read them too.

export const ROWS_CHOICES = [25, 50, 100] as const
export type RowsPerPage = (typeof ROWS_CHOICES)[number]
/** What a list shows when nothing else says. */
export const DEFAULT_ROWS: RowsPerPage = 50

/** A rows choice read from an address or a cookie; anything else is null. */
export function parseRows(value: string | null | undefined): RowsPerPage | null {
  return ROWS_CHOICES.find((rows) => String(rows) === value?.trim()) ?? null
}
