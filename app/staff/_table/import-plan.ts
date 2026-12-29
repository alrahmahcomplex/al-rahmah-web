import type { CellGetter, DraftChange, RowDrafts } from "@/components/kit"
import type { ImportColumn, ImportRecord } from "@/lib/import"
import type { CellValue } from "@/lib/table-board"
import type { TableSheet } from "@/lib/table-file"
import type { PageColumn } from "@/lib/table-page"

// Import on a table page (#811, lifted from Interviews for #828): what a
// file's rows would change, worked out in the browser over the rows on the
// page. Pure. Nothing is saved: the changes become drafts, which the Save
// check, each cell's rules and the database judge as any edit. A page gives
// its columns and its own rules in its import-plan.ts; the file is read by
// read-import.ts and the sheet is table-import.tsx.

export const IMPORT_LIMITS = { maxBytes: 750 * 1024, maxRows: 5000, maxUnpackedBytes: 16 * 1024 * 1024, maxEntries: 200 } as const
export const IMPORT_ACCEPT = ".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"

export type ImportRows<Key extends string = string> = readonly ImportRecord<Key>[]

/** What reading a file gives the page: its rows, or why it was refused. */
export type ImportAnswer<Key extends string = string> = { ok: true; rows: ImportRows<Key> } | { ok: false; message: string }

/** The file's columns, by the table's own names, so a file exported from it reads back. Only `needed` must be there. */
export function importColumns<Key extends string>(columns: readonly { key: Key; label: string }[], needed: Key): ImportColumn<Key>[] {
  return columns.map(({ key, label }) => ({ key, header: label, optional: key !== needed }))
}

export function refusedSheet(refused: ImportPlan["refused"]): TableSheet {
  return { name: "Rows left out", columns: ["Row", "Reason"], rows: refused.map(({ row, why }) => [row, why]) }
}

/** A file's cell as the table holds it, or why it can't be read. */
export type ImportCell = { ok: true; value: CellValue } | { ok: false; why: string }

export const unreadable = (label: string, text: string): ImportCell => ({ ok: false, why: `${label} can’t be “${text}”.` })

/** One of a column's options, however it is spaced or capitalised. */
export function readOption(label: string, text: string, options: readonly string[]): ImportCell {
  const plain = text.replace(/\s+/g, " ").toLowerCase()
  const option = options.find((each) => each.toLowerCase() === plain)
  return option ? { ok: true, value: option } : unreadable(label, text)
}

export type ImportPlan = {
  changes: DraftChange[]
  /** How many of the table's rows they are in. */
  rows: number
  refused: { row: number; why: string }[]
  /** The names of the file's columns the person can't edit here. */
  locked: string[]
}

/** What a page's import goes by. */
export type ImportRules<Row, Key extends string> = {
  /** Every column a file may hold, in the table's order. */
  columns: readonly Pick<PageColumn<Row, Key>, "key" | "label" | "noneLabel" | "value">[]
  /** The table's row a file's row is about, or why there is none. */
  find: (cells: Readonly<Record<Key, string>>) => { row: Row } | { why: string }
  /** The columns `find` reads. They are never listed as left out. */
  finds: readonly Key[]
  /** The column that names the row. It is listed as left out only when the file says another name. */
  name: Key
  /** What a row is, for one that is in the file twice: "The same interview as row 4." */
  thing: string
  /** The columns the person can edit, in the order a row's cells are taken. */
  takes: readonly Key[]
  read: (key: Key, text: string, now: CellValue) => ImportCell
  /** Why this row's cell can't be changed now, or null. */
  blockedWhy?: (row: Row, key: Key, get: CellGetter) => string | null
  /** The other changes one brings. */
  afterEdit?: (row: Row, key: Key, to: CellValue, get: CellGetter) => readonly DraftChange[]
}

/**
 * What a file changes. A cell left empty changes nothing. A row with a value
 * that can't be read, or that the row can't take, is left out whole, with why.
 * A value that only breaks a rule goes in and shows red, as when it is typed.
 */
export function planRows<Row extends { id: string }, Key extends string>(
  records: ImportRows<Key>,
  drafts: (id: string) => RowDrafts | undefined,
  { columns, find, finds, name, thing, takes, read, blockedWhy, afterEdit }: ImportRules<Row, Key>,
): ImportPlan {
  const byKey = new Map<string, (typeof columns)[number]>(columns.map((column) => [column.key, column]))
  const saved = (row: Row, key: string) => byKey.get(key)!.value(row)
  const plan: ImportPlan = { changes: [], rows: 0, refused: [], locked: [] }
  const locked = new Set<Key>()
  const seen = new Map<string, number>()

  for (const { sheetRow, cells } of records) {
    const refuse = (why: string) => plan.refused.push({ row: sheetRow, why })
    const found = find(cells)
    if ("why" in found) {
      refuse(found.why)
      continue
    }
    const { row } = found
    const before = seen.get(row.id)
    if (before !== undefined) {
      refuse(`The same ${thing} as row ${before}.`)
      continue
    }
    seen.set(row.id, sheetRow)

    const waiting = drafts(row.id)
    const now = new Map<string, CellValue>()
    const start = (key: string): CellValue => (waiting && key in waiting ? waiting[key].to : saved(row, key))
    const get: CellGetter = (key) => (now.has(key) ? now.get(key)! : start(key))
    const given = (key: Key) => {
      const text = cells[key].trim()
      return text === "" || text === byKey.get(key)!.noneLabel ? null : text
    }

    for (const { key } of columns) {
      if (finds.includes(key) || given(key) === null) continue
      if (key === name ? given(key)!.toUpperCase() !== String(saved(row, key)).toUpperCase() : !takes.includes(key)) locked.add(key)
    }
    let why: string | null = null
    for (const key of takes) {
      const text = given(key)
      if (text === null) continue
      const cell = read(key, text, get(key))
      if (!cell.ok) why = cell.why
      else if (cell.value !== get(key)) {
        why = blockedWhy?.(row, key, get) ?? null
        if (!why) {
          now.set(key, cell.value)
          for (const also of afterEdit?.(row, key, cell.value, get) ?? []) now.set(also.key, also.to)
        }
      }
      if (why) break
    }
    if (why) {
      refuse(why)
      continue
    }
    const changed = [...now].filter(([key, to]) => to !== start(key))
    if (changed.length === 0) continue
    plan.rows += 1
    for (const [key, to] of changed) plan.changes.push({ id: row.id, key, from: saved(row, key), to })
  }
  plan.locked = columns.filter((column) => locked.has(column.key)).map((column) => column.label)
  return plan
}
