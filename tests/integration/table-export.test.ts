import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { APPLICANT_COLUMNS } from "@/app/staff/applicants/board"
import { ENROLLMENT_COLUMN_LABELS } from "@/app/staff/enrollments/board"
import { INTERVIEW_COLUMNS } from "@/app/staff/interviews/board"
import { PROMO_COLUMNS } from "@/app/staff/promo-codes/board"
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

// Promo codes have no enrollment year (#817).
const PROMO_RECORD: TableExportRecord = {
  kind: "promo_codes",
  columns: ["code", "last_day"],
  rowCount: 3,
  output: "pdf",
  enrollmentYear: null,
  scope: "full",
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

  test("every column of each table can be taken, and a table without a year records none", async () => {
    const staff = await createThrowawayStaff(["leads.view"])
    const client = await signedIn(staff)
    const interviews = { ...RECORD, columns: INTERVIEW_COLUMNS.map((column) => column.key) }
    const promo = { ...PROMO_RECORD, columns: PROMO_COLUMNS.map((column) => column.key) }
    for (const record of [interviews, promo]) expect(await recordTableExport(client, record)).toEqual({ ok: true, data: null })
    expect(await logsOf(staff.id)).toEqual(
      expect.arrayContaining([
        { kind: "interviews", columns: interviews.columns, row_count: 12, output: "print", filters: { enrollment_year: 2027, scope: "current_view" } },
        { kind: "promo_codes", columns: promo.columns, row_count: 3, output: "pdf", filters: { scope: "full" } },
      ]),
    )
  })

  // Every role in use sees students, so the staff refused are those switched off.
  test("staff switched off or on a retired role, an agent and someone signed out are refused, and nothing is recorded", async () => {
    for (const staff of [DEACTIVATED, RETIRED_ROLE]) {
      expect(await recordTableExport(await signedIn(staff), RECORD)).toEqual({ ok: false, error: "forbidden" })
      expect(await recordTableExport(await signedIn(staff), PROMO_RECORD)).toEqual({ ok: false, error: "forbidden" })
      expect(await logsOf(staff.id)).toEqual([])
    }
    expect(await recordTableExport(await signedIn(SEEDED_AGENT), RECORD)).toEqual({ ok: false, error: "forbidden" })
    expect(await recordTableExport(await signedIn(SEEDED_AGENT), PROMO_RECORD)).toEqual({ ok: false, error: "forbidden" })
    expect(await recordTableExport(anonClient(), RECORD)).toEqual({ ok: false, error: "forbidden" })
    expect(await recordTableExport(anonClient(), PROMO_RECORD)).toEqual({ ok: false, error: "forbidden" })
  })

  test("the Marketing Agents table is recorded without a year, and an agent's mobile goes out only with leads.export", async () => {
    const AGENTS: TableExportRecord = { kind: "agents", columns: ["registered", "agent", "code", "status", "account", "discount", "applicants"], rowCount: 3, output: "xlsx", enrollmentYear: null, scope: "full" }
    const withMobile = { ...AGENTS, columns: ["agent", "mobile"] }
    const staff = await createThrowawayStaff(["leads.view"])
    const client = await signedIn(staff)
    expect(await recordTableExport(client, withMobile)).toEqual({ ok: false, error: "forbidden" })
    expect(await recordTableExport(client, { ...AGENTS, enrollmentYear: 2027 })).toEqual({ ok: false, error: "invalid" })
    expect(await recordTableExport(client, { ...AGENTS, columns: ["agent", "student"] })).toEqual({ ok: false, error: "invalid" })
    expect(await logsOf(staff.id)).toEqual([])
    expect(await recordTableExport(client, AGENTS)).toEqual({ ok: true, data: null })
    expect(await logsOf(staff.id)).toEqual([{ kind: "agents", columns: AGENTS.columns, row_count: 3, output: "xlsx", filters: { scope: "full" } }])

    const exporter = await createThrowawayStaff(["leads.view", "leads.export"])
    expect(await recordTableExport(await signedIn(exporter), withMobile)).toEqual({ ok: true, data: null })
    expect(await logsOf(exporter.id)).toMatchObject([{ kind: "agents", columns: ["agent", "mobile"] }])
  })

  test("the Enrollments table's money goes out only with payments.view, and a custodian's phone only with leads.export", async () => {
    const RECORDED: TableExportRecord = { kind: "enrollments", columns: ["status", "since", "student", "stream", "custodian"], rowCount: 4, output: "xlsx", enrollmentYear: 2027, scope: "full" }
    const MONEY = ["enrolled_by", "fee", "discount", "paid", "balance", "next", "due"]
    const [plain, money, contacts, both] = await Promise.all(
      [["leads.view"], ["leads.view", "payments.view"], ["leads.view", "leads.export"], ["leads.view", "payments.view", "leads.export"]].map(async (permissions) => {
        const staff = await createThrowawayStaff(permissions)
        return { id: staff.id, client: await signedIn(staff) }
      }),
    )
    const record = (who: typeof plain, columns: readonly string[]) => recordTableExport(who.client, { ...RECORDED, columns })
    const refused = { ok: false, error: "forbidden" }
    for (const column of MONEY) for (const who of [plain, contacts]) expect(await record(who, ["student", column]), column).toEqual(refused)
    for (const who of [plain, money]) expect(await record(who, ["student", "custodian_phone"])).toEqual(refused)
    for (const who of [plain, money, contacts]) expect(await logsOf(who.id)).toEqual([])
    // The year is this table's own.
    expect(await recordTableExport(plain.client, { ...RECORDED, enrollmentYear: null })).toEqual({ ok: false, error: "invalid" })

    const done = { ok: true, data: null }
    expect(await record(plain, RECORDED.columns)).toEqual(done)
    expect(await record(money, ["student", ...MONEY])).toEqual(done)
    expect(await record(contacts, ["student", "custodian_phone"])).toEqual(done)
    // Every column the page can take, by its own key.
    const every = Object.keys(ENROLLMENT_COLUMN_LABELS)
    expect(await record(both, every)).toEqual(done)
    expect(await logsOf(both.id)).toEqual([{ kind: "enrollments", columns: every, row_count: 4, output: "xlsx", filters: { enrollment_year: 2027, scope: "full" } }])
  })

  test("the Applicants table is recorded with its year, and a parent's details go out only with leads.export", async () => {
    const contacts = ["parent", "parent_mobile", "whatsapp"]
    const all = APPLICANT_COLUMNS.map((column) => column.key)
    const APPLICANTS: TableExportRecord = { kind: "applicants", columns: all.filter((key) => !contacts.includes(key)), rowCount: 4, output: "xlsx", enrollmentYear: 2027, scope: "current_view" }
    const staff = await createThrowawayStaff(["leads.view"])
    const client = await signedIn(staff)
    for (const key of contacts) expect(await recordTableExport(client, { ...APPLICANTS, columns: ["student", key] })).toEqual({ ok: false, error: "forbidden" })
    expect(await recordTableExport(client, { ...APPLICANTS, enrollmentYear: null })).toEqual({ ok: false, error: "invalid" })
    expect(await recordTableExport(client, { ...APPLICANTS, columns: ["student", "relationship"] })).toEqual({ ok: false, error: "invalid" })
    expect(await logsOf(staff.id)).toEqual([])
    expect(await recordTableExport(client, APPLICANTS)).toEqual({ ok: true, data: null })
    expect(await logsOf(staff.id)).toEqual([{ kind: "applicants", columns: APPLICANTS.columns, row_count: 4, output: "xlsx", filters: { enrollment_year: 2027, scope: "current_view" } }])

    const exporter = await createThrowawayStaff(["leads.view", "leads.export"])
    expect(await recordTableExport(await signedIn(exporter), { ...APPLICANTS, columns: all })).toEqual({ ok: true, data: null })
    expect(await logsOf(exporter.id)).toMatchObject([{ kind: "applicants", columns: all }])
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
      { kind: "agents" },
      { scope: "everything" },
      { enrollmentYear: null },
      // One table's columns and year are not another's.
      { columns: ["code"] },
      { ...PROMO_RECORD, columns: ["student"] },
      { ...PROMO_RECORD, enrollmentYear: 2027 },
      { ...PROMO_RECORD, kind: "agents" },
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
