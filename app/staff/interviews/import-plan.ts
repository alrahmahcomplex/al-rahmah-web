import type { CellGetter, DraftChange, RowDrafts } from "@/components/kit"
import type { ImportColumn, ImportRecord } from "@/lib/import"
import { schoolOfClass } from "@/lib/school-of-class"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import type { CellValue } from "@/lib/table-board"
import type { TableSheet } from "@/lib/table-file"

import { INTERVIEW_COLUMNS, type BoardRow, type ColumnKey } from "./board"
import { COLUMN_LABELS, NONE_WORDS } from "./column-words"
import { afterEdit, blockedWhy, CELL_FIELDS } from "./rules"

// Import on the Interviews table (#811, prototype AWArJ7kASGbcg3GeC7UyVM
// v35): what a file's rows would change, worked out in the browser over the
// rows on the page. Pure. Nothing is saved: the changes become drafts, which
// the Save check, each cell's rules and the database judge as any edit.

/** The file's columns, by the table's own names, so a file exported from it reads back. Only the Admission Number must be there. */
export const IMPORT_COLUMNS: readonly ImportColumn<ColumnKey>[] = INTERVIEW_COLUMNS.map(({ key }) => ({
  key,
  header: COLUMN_LABELS[key],
  optional: key !== "admission",
}))

export const IMPORT_LIMITS = { maxBytes: 750 * 1024, maxRows: 5000, maxUnpackedBytes: 16 * 1024 * 1024, maxEntries: 200 } as const
export const IMPORT_ACCEPT = ".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"

export type ImportRows = readonly ImportRecord<ColumnKey>[]

// They say which student a row is; a name is changed in its own sheet.
const NAMES_THE_ROW: readonly ColumnKey[] = ["admission", "sn", "student"]
// They find the interview, so they are never listed as columns left out.
const FOUND_BY: readonly ColumnKey[] = ["admission", "sn"]
// The Result first: Interviewed and Score come with it.
const ORDER: readonly ColumnKey[] = ["class", "boarding", "gender", "result", "interviewed", "score", "fee"]

/** The columns of the template: which student, then what the person can edit. */
export function templateSheet(mayEdit: (key: ColumnKey) => boolean): TableSheet {
  const keys = INTERVIEW_COLUMNS.map((column) => column.key).filter((key) => CELL_FIELDS[key] && mayEdit(key))
  return { name: "Interviews", columns: [...NAMES_THE_ROW, ...keys].map((key) => COLUMN_LABELS[key]), rows: [] }
}

export function refusedSheet(refused: readonly { row: number; why: string }[]): TableSheet {
  return { name: "Rows left out", columns: ["Row", "Reason"], rows: refused.map(({ row, why }) => [row, why]) }
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const FULL_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

/** A day as "YYYY-MM-DD": 2026-12-15, 15 Dec 2026 or 15/12/2026 (the day first). Null when it is none of these, or no such day. */
export function readDay(text: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  const slashes = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text)
  const words = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i.exec(text)
  let parts: [number, number, number] | null = null
  if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
  else if (slashes) parts = [Number(slashes[3]), Number(slashes[2]), Number(slashes[1])]
  else if (words) {
    const name = words[2].toLowerCase()
    const month = FULL_MONTHS.includes(name) ? FULL_MONTHS.indexOf(name) : name === "sept" ? 8 : MONTHS.indexOf(name)
    if (month >= 0) parts = [Number(words[3]), month + 1, Number(words[1])]
  }
  if (!parts) return null
  const [year, month, day] = parts
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

type Read = { ok: true; value: CellValue } | { ok: false; why: string }

/** A file's cell as the table holds it. */
function readCell(key: ColumnKey, text: string, sees: readonly School[], now: CellValue): Read {
  const cannot: Read = { ok: false, why: `${COLUMN_LABELS[key]} can’t be “${text}”.` }
  if (key === "interviewed") {
    const day = readDay(text)
    return day ? { ok: true, value: day } : cannot
  }
  if (key === "score") {
    const typed = /^(\d{1,6}(?:\.\d+)?)\s*(%?)$/.exec(text)
    if (!typed) return cannot
    const score = Number(typed[1])
    // Excel keeps 74% as 0.74 and 100% as 1. A score that is already that low, in a file exported from the table, stays.
    if (!typed[2] && score > 0 && score <= 1 && score !== now) return { ok: false, why: "Write the score as 74, not 74%." }
    return { ok: true, value: score }
  }
  const options: readonly string[] =
    key === "class" ? LEAD_CLASSES.filter((name) => sees.includes(schoolOfClass(name))) : (INTERVIEW_COLUMNS.find((column) => column.key === key)?.options ?? [])
  const plain = text.replace(/\s+/g, " ").toLowerCase()
  const option = options.find((each) => each.toLowerCase() === plain)
  return option ? { ok: true, value: option } : cannot
}

export type ImportPlan = {
  changes: DraftChange[]
  /** How many of the table's rows they are in. */
  rows: number
  refused: { row: number; why: string }[]
  /** The names of the file's columns the person can't edit here. */
  locked: string[]
}

/**
 * What a file changes. Its rows are matched by Admission Number, and by S/N
 * when the file has it: a student who took a retake has two interviews in the
 * year, and a row without its S/N could be either. A cell left empty changes
 * nothing. A row with a value that can't be read, or that this
 * student can't take, is left out whole, with why. A score or date that only
 * breaks a rule goes in and shows red, as when it is typed.
 */
export function planImport(
  records: ImportRows,
  { rows, drafts, mayEdit, sees, today }: { rows: readonly BoardRow[]; drafts: (id: string) => RowDrafts | undefined; mayEdit: (key: ColumnKey) => boolean; sees: readonly School[]; today: string },
): ImportPlan {
  // More than one when the student took a retake.
  const byNumber = new Map<string, BoardRow[]>()
  for (const row of rows) {
    const number = row.admissionNumber.toUpperCase()
    byNumber.set(number, [...(byNumber.get(number) ?? []), row])
  }
  const saved = (row: BoardRow, key: string) => INTERVIEW_COLUMNS.find((column) => column.key === key)!.value(row)
  const plan: ImportPlan = { changes: [], rows: 0, refused: [], locked: [] }
  const locked = new Set<ColumnKey>()
  const seen = new Map<string, number>()

  for (const { sheetRow, cells } of records) {
    const refuse = (why: string) => plan.refused.push({ row: sheetRow, why })
    const number = cells.admission.trim()
    if (!number) {
      refuse("No Admission Number.")
      continue
    }
    const interviews = byNumber.get(number.toUpperCase())
    if (!interviews) {
      refuse(`No student with Admission Number ${number}.`)
      continue
    }
    const sn = cells.sn.trim()
    if (!sn && interviews.length > 1) {
      refuse(`${number} has ${interviews.length} interviews this year. Add the S/N of the one to change.`)
      continue
    }
    const row = sn ? interviews.find((each) => each.serialNumber === Number(sn)) : interviews[0]
    if (!row) {
      refuse(`S/N ${sn} is not an interview of ${number}.`)
      continue
    }
    const before = seen.get(row.id)
    if (before !== undefined) {
      refuse(`The same interview as row ${before}.`)
      continue
    }
    seen.set(row.id, sheetRow)

    const waiting = drafts(row.id)
    const now = new Map<string, CellValue>()
    const start = (key: string): CellValue => (waiting && key in waiting ? waiting[key].to : saved(row, key))
    const get: CellGetter = (key) => (now.has(key) ? now.get(key)! : start(key))
    const given = (key: ColumnKey) => {
      const text = cells[key].trim()
      return text === "" || text === NONE_WORDS[key] ? null : text
    }

    let why: string | null = null
    for (const { key } of INTERVIEW_COLUMNS) {
      if (FOUND_BY.includes(key) || given(key) === null) continue
      if (key === "student" ? given(key)!.toUpperCase() !== row.studentName.toUpperCase() : !CELL_FIELDS[key] || !mayEdit(key)) locked.add(key)
    }
    for (const key of ORDER) {
      const text = given(key)
      if (text === null || !mayEdit(key)) continue
      const read = readCell(key, text, sees, get(key))
      if (!read.ok) why = read.why
      else if (read.value !== get(key)) {
        why = blockedWhy(key, row, get)
        if (!why) {
          now.set(key, read.value)
          for (const also of afterEdit(row, key, read.value, get, today)) now.set(also.key, also.to)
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
  plan.locked = INTERVIEW_COLUMNS.filter((column) => locked.has(column.key)).map((column) => COLUMN_LABELS[column.key])
  return plan
}
