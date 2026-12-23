import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { recordTableExport, type TableExportRecord } from "@/lib/services/table-export"

import { anonClient, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { DEACTIVATED, RETIRED_ROLE, SEEDED_AGENT } from "../support/fixtures"

// record_table_export (#811): who took a standard table out, which columns,
// how many rows and as what. Its rows are read by the page, under the
// caller's own row-level security.

const RECORD: TableExportRecord = {
  kind: "interviews",
  columns: ["sn", "student", "score"],
  rowCount: 12,
  output: "print",
  enrollmentYear: 2027,
  scope: "current_view",
}

const logsOf = (staffId: string) =>
  inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query("select kind, columns, row_count, output, filters from public.export_log where exported_by = $1", [staffId])
    return rows
  })

describe("recording a table's export", () => {
  test("staff who can see the table leave one record, and it is in the audit history", async () => {
    const staff = await createThrowawayStaff(["leads.view"])
    expect(await recordTableExport(await signedIn(staff), RECORD)).toEqual({ ok: true, data: null })
    expect(await logsOf(staff.id)).toEqual([
      { kind: "interviews", columns: RECORD.columns, row_count: 12, output: "print", filters: { enrollment_year: 2027, scope: "current_view" } },
    ])
    const audited = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query("select scope, new_values ->> 'output' as output from public.audit_log where table_name = 'export_log' and actor_staff_id = $1", [staff.id])
      return rows
    })
    expect(audited).toEqual([{ scope: "staff_admin", output: "print" }])
  })

  // Every role in use sees students, so the staff refused are those switched off.
  test("staff switched off or on a retired role, an agent and someone signed out are refused, and nothing is recorded", async () => {
    for (const staff of [DEACTIVATED, RETIRED_ROLE]) {
      expect(await recordTableExport(await signedIn(staff), RECORD)).toEqual({ ok: false, error: "forbidden" })
      expect(await logsOf(staff.id)).toEqual([])
    }
    expect(await recordTableExport(await signedIn(SEEDED_AGENT), RECORD)).toEqual({ ok: false, error: "forbidden" })
    expect(await recordTableExport(anonClient(), RECORD)).toEqual({ ok: false, error: "forbidden" })
  })

  test("a record that isn't the table's own shape is refused", async () => {
    const staff = await createThrowawayStaff(["leads.view"])
    const client = await signedIn(staff)
    const bad: Record<string, unknown>[] = [
      { columns: [] },
      { columns: ["student", "student"] },
      { columns: ["student", "guardian_phone"] },
      { rowCount: -1 },
      { output: "docx" },
      { kind: "students" },
      { scope: "everything" },
      { enrollmentYear: null },
    ]
    const answers = await Promise.all(bad.map((change) => recordTableExport(client, { ...RECORD, ...change } as TableExportRecord)))
    expect(answers).toEqual(bad.map(() => ({ ok: false, error: "invalid" })))
    // The filters hold the year and the choice alone, so no student's name or number gets into them.
    const { error } = await client.rpc("record_table_export", {
      kind: "interviews",
      columns: ["student"],
      row_count: 1,
      output: "csv",
      filters: { enrollment_year: 2027, scope: "full", query: "ASHA" },
    })
    expect(error?.message).toBe("invalid")
    expect(await logsOf(staff.id)).toEqual([])
  })
})
