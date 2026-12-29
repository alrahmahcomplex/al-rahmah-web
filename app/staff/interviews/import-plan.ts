import type { RowDrafts } from "@/components/kit"
import type { ImportColumn } from "@/lib/import"
import { schoolOfClass } from "@/lib/school-of-class"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import type { CellValue } from "@/lib/table-board"
import type { TableSheet } from "@/lib/table-file"

import { importColumns, planRows, readOption, unreadable, type ImportCell, type ImportPlan, type ImportRows as Rows } from "../_table/import-plan"
import { INTERVIEW_COLUMNS, type BoardRow, type ColumnKey } from "./board"
import { COLUMN_LABELS } from "./column-words"
import { afterEdit, blockedWhy, CELL_FIELDS } from "./rules"

// Import on the Interviews table (#811, prototype AWArJ7kASGbcg3GeC7UyVM
// v35): the page's own part of it. What every table's import shares is
// ../_table/import-plan.ts.

/** The file's columns. Only the Admission Number must be there. */
export const IMPORT_COLUMNS: readonly ImportColumn<ColumnKey>[] = importColumns(INTERVIEW_COLUMNS, "admission")

export type ImportRows = Rows<ColumnKey>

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

/** A file's cell as the table holds it. */
function readCell(key: ColumnKey, text: string, sees: readonly School[], now: CellValue): ImportCell {
  if (key === "interviewed") {
    const day = readDay(text)
    return day ? { ok: true, value: day } : unreadable(COLUMN_LABELS[key], text)
  }
  if (key === "score") {
    const typed = /^(\d{1,6}(?:\.\d+)?)\s*(%?)$/.exec(text)
    if (!typed) return unreadable(COLUMN_LABELS[key], text)
    const score = Number(typed[1])
    // Excel keeps 74% as 0.74 and 100% as 1. A score that is already that low, in a file exported from the table, stays.
    if (!typed[2] && score > 0 && score <= 1 && score !== now) return { ok: false, why: "Write the score as 74, not 74%." }
    return { ok: true, value: score }
  }
  const options = key === "class" ? LEAD_CLASSES.filter((name) => sees.includes(schoolOfClass(name))) : (INTERVIEW_COLUMNS.find((column) => column.key === key)?.options ?? [])
  return readOption(COLUMN_LABELS[key], text, options)
}

/**
 * What a file changes. Its rows are matched by Admission Number, and by S/N
 * when the file has it: a student who took a retake has two interviews in the
 * year, and a row without its S/N could be either. A score or date that only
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
  return planRows(records, drafts, {
    columns: INTERVIEW_COLUMNS,
    finds: FOUND_BY,
    find: (cells) => {
      const number = cells.admission.trim()
      if (!number) return { why: "No Admission Number." }
      const interviews = byNumber.get(number.toUpperCase())
      if (!interviews) return { why: `No student with Admission Number ${number}.` }
      const sn = cells.sn.trim()
      if (!sn && interviews.length > 1) return { why: `${number} has ${interviews.length} interviews this year. Add the S/N of the one to change.` }
      const row = sn ? interviews.find((each) => each.serialNumber === Number(sn)) : interviews[0]
      return row ? { row } : { why: `S/N ${sn} is not an interview of ${number}.` }
    },
    name: "student",
    thing: "interview",
    takes: ORDER.filter(mayEdit),
    read: (key, text, now) => readCell(key, text, sees, now),
    blockedWhy: (row, key, get) => blockedWhy(key, row, get),
    afterEdit: (row, key, to, get) => afterEdit(row, key, to, get, today),
  })
}
