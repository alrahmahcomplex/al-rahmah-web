import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Result } from "@/lib/services/result"
import type { StaffMember } from "@/lib/services/staff-auth"
import type { TableScope } from "@/lib/table-file"
import type { ListState, SeenRows, TablePage } from "@/lib/table-page"

// The only place that makes `SeenRows`, the rows a list takes (#815). It is
// server-only, so a value a person may not see is gone from the rows before
// any of them go to the browser. Apart from take-out.ts, so a page that needs
// only this doesn't carry the PDF and workbook makers.

/** What a page may need to read its rows. */
export type RowsAsk = {
  /** null on a page without one. */
  year: number | null
  /** The person reading, for words in a row that depend on their permissions. */
  staff: StaffMember
  /**
   * The list as its address has it, for a list only a link opens whose rows must be marked first. It comes from the
   * browser. Don't narrow the rows by it: they are narrowed afterwards, and only for Current view.
   */
  state: ListState
  /**
   * The columns Export or Print takes out, as the person may; left out when the page itself reads. A value only
   * Full table holds is read when its column is here, and never sent with the page's rows.
   */
  columns?: readonly string[]
  /**
   * What Export or Print takes; left out when the page itself reads. A page whose links open a list of their own may
   * read that list alone for Current view. The other two choices take the whole list.
   */
  scope?: TableScope
}

/** Rows a page has already read, as the person may see them: a value whose column's `needsToSee` they lack is gone. */
export function seenRows<Row, Key extends string>(table: TablePage<Row, Key>, staff: Pick<StaffMember, "permissions">, rows: readonly Row[]): SeenRows<Row> {
  const without = table.columns.flatMap(({ needsToSee }) => (needsToSee && !staff.permissions.includes(needsToSee.permission) ? [needsToSee.without] : []))
  return (without.length === 0 ? rows : rows.map((row) => without.reduce((left, take) => take(left), row))) as SeenRows<Row>
}

/** The rows of a page's `TableSource`, read as Export and Print read them, as the person may see them. */
export async function readSeenRows<Row>(
  { table, readRows }: { table: TablePage<Row>; readRows: (supabase: SupabaseClient, ask: RowsAsk) => Promise<Result<Row[], "unavailable">> },
  supabase: SupabaseClient,
  ask: RowsAsk,
): Promise<Result<SeenRows<Row>, "unavailable">> {
  const read = await readRows(supabase, ask)
  return read.ok ? { ok: true, data: seenRows(table, ask.staff, read.data) } : read
}
