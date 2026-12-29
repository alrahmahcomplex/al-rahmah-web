import { orLost } from "@/lib/save"
import type { LeadClass, StudentGender } from "@/lib/services/leads"

import type { EditedRow } from "../_table/table-edits"
import type { CheckRead } from "./cells"
import { readSaveCheck } from "./read-actions"

/**
 * What the Save check says beside the Class, Day or boarding and Gender
 * changes of these rows, by row id; a row that couldn't be read is left out,
 * and its changes show without it.
 */
export async function readDetails<Row extends { id: string; gender: StudentGender | null }>(
  rows: readonly EditedRow<Row>[],
  leadIdOf: (row: Row) => string,
): Promise<ReadonlyMap<string, CheckRead>> {
  const asks = rows.flatMap(({ row, changes }) => {
    if (!changes.class && !changes.boarding && !changes.gender) return []
    return [
      {
        rowId: row.id,
        leadId: leadIdOf(row),
        className: (changes.class?.to ?? null) as LeadClass | null,
        dayOrBoarding: (changes.boarding?.to ?? null) as string | null,
        seat: !!changes.class || !!changes.gender,
        gender: ((changes.gender?.to ?? null) as StudentGender | null) ?? row.gender,
      },
    ]
  })
  const answer = asks.length ? await orLost(() => readSaveCheck(asks), null) : []
  return new Map((answer ?? []).map((read) => [read.rowId, read]))
}
