import type { RowDrafts } from "@/components/kit"
import type { ImportColumn } from "@/lib/import"
import { schoolOfClass } from "@/lib/school-of-class"
import { DAY_OR_BOARDING, LEAD_CLASSES, STUDENT_GENDERS } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import type { TableSheet } from "@/lib/table-file"

import { importColumns, planRows, readOption, type ImportPlan, type ImportRows } from "../_table/import-plan"
import { DETAIL_FIELDS, type DetailKey } from "../student-cells/cells"
import { ENROLLMENT_FILE_COLUMNS, type BoardRow } from "./board"

// Import on the Enrollments table (#828, prototype v6): the page's own part
// of it. What every table's import shares is ../_table/import-plan.ts. A file
// changes only Class, Day or boarding and Gender; it adds no students.

const label = (key: string) => ENROLLMENT_FILE_COLUMNS.find((column) => column.key === key)!.label
const TAKES = Object.keys(DETAIL_FIELDS) as DetailKey[]

/** The file's columns, whatever the person sees, so any of them is named as left out. Only the Admission Number must be there. */
export const IMPORT_COLUMNS: readonly ImportColumn<string>[] = importColumns(ENROLLMENT_FILE_COLUMNS, "admission")

/** The columns of the template: which student, then what a file can change. */
export function templateSheet(): TableSheet {
  return { name: "Enrollments", columns: ["admission", "student", ...TAKES].map(label), rows: [] }
}

/** An Admission Number as typed, in small letters or with spaces in it, as the table has it. */
const numberKey = (text: string) => text.replace(/\s+/g, "").toUpperCase()

/**
 * What a file changes. A student has one row in a year, so the Admission
 * Number finds it. One who is in another year, in a school the person can't
 * see or in no list at all gets the same answer. A Class or Day or boarding
 * that would end the enrolment goes in and shows red, as when it is picked.
 */
export function planImport(records: ImportRows, { rows, drafts, sees }: { rows: readonly BoardRow[]; drafts: (id: string) => RowDrafts | undefined; sees: readonly School[] }): ImportPlan {
  const byNumber = new Map(rows.map((row) => [numberKey(row.admissionNumber), row]))
  const options: Record<string, readonly string[]> = {
    class: LEAD_CLASSES.filter((name) => sees.includes(schoolOfClass(name))),
    boarding: DAY_OR_BOARDING,
    gender: STUDENT_GENDERS,
  } satisfies Record<DetailKey, readonly string[]>
  return planRows(records, drafts, {
    columns: ENROLLMENT_FILE_COLUMNS,
    finds: ["admission"],
    find: (cells) => {
      const number = cells.admission.trim()
      if (!number) return { why: "No Admission Number." }
      const row = byNumber.get(numberKey(number))
      return row ? { row } : { why: `No student with Admission Number ${number} in this year.` }
    },
    name: "student",
    thing: "student",
    takes: TAKES,
    read: (key, text) => readOption(label(key), text, options[key]),
  })
}
