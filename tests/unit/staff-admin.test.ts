import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

import {
  assignRole,
  createRoleFromTemplate,
  describeAuditRow,
  describeHistory,
  getStaffAdminHistory,
  type AuditRow,
  type HistoryLookup,
} from "@/lib/services/staff-admin"

// A stand-in for the Supabase SDK: `rpc` answers with the given error, the
// way PostgREST reports a `raise exception` (message and details).
function fakeSupabase(error: { message: string; details?: string | null; code?: string } | null = null) {
  const rpc = vi.fn().mockResolvedValue({ data: error ? null : { name: "Baraka Said", role: "Accountant" }, error })
  return { client: { rpc } as unknown as SupabaseClient, rpc }
}

describe("createRoleFromTemplate", () => {
  function fakeWithRoles(
    roles: { id: string; name: string; retired: boolean }[],
    readError: { message: string } | null = null,
    managedIds: string[] = [],
  ) {
    const rpc = vi.fn().mockResolvedValue({ data: { id: "new-role", role: "Made" }, error: null })
    const select = vi.fn().mockResolvedValue({ data: readError ? null : roles, error: readError })
    const pairs = { select: () => ({ eq: vi.fn().mockResolvedValue({ data: managedIds.map((id) => ({ role_id: "someone", managed_role_id: id })), error: null }) }) }
    const from = vi.fn((table: string) => (table === "role_managed_roles" ? pairs : { select }))
    return { client: { rpc, from } as unknown as SupabaseClient, rpc, from }
  }

  it("brings a template's permissions and links the current roles by name, both ways", async () => {
    const { client, rpc } = fakeWithRoles([
      { id: "staff", name: "Admissions Staff", retired: false },
      { id: "admin", name: "Administrator", retired: false },
      { id: "old", name: "Accountant", retired: true },
    ])
    expect(await createRoleFromTemplate(client, "Front office lead", "Admissions Manager")).toEqual({
      ok: true,
      data: { id: "new-role", role: "Made" },
    })
    expect(rpc).toHaveBeenCalledWith("create_role", {
      name: "Front office lead",
      permissions: expect.arrayContaining(["agents.approve", "leads.view"]),
      manages: ["staff"],
      managed_by: ["admin"],
    })
  })

  it("leaves out a role that already has its managing role (#615)", async () => {
    const { client, rpc } = fakeWithRoles([{ id: "staff", name: "Admissions Staff", retired: false }], null, ["staff"])
    await createRoleFromTemplate(client, "Second office lead", "Admissions Manager")
    expect(rpc).toHaveBeenCalledWith("create_role", expect.objectContaining({ manages: [] }))
  })

  it("refuses an unknown template and fails closed when the roles can't be read, creating nothing", async () => {
    const unknown = fakeWithRoles([])
    expect(await createRoleFromTemplate(unknown.client, "X", "Chief Everything")).toMatchObject({ ok: false, error: { code: "unknown_template" } })
    const down = fakeWithRoles([], { message: "fetch failed" })
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await createRoleFromTemplate(down.client, "X", "Accountant")).toMatchObject({ ok: false, error: { code: "unavailable" } })
    expect(unknown.rpc).not.toHaveBeenCalled()
    expect(down.rpc).not.toHaveBeenCalled()
  })
})

describe("refusal messages", () => {
  it("reports an unknown database error as unavailable, never showing it raw", async () => {
    const client = fakeSupabase({ message: "connection terminated unexpectedly" }).client

    expect(await assignRole(client, "staff-1", "role-1")).toEqual({
      ok: false,
      error: { code: "unavailable", message: "The change could not be saved. Try again in a moment." },
    })
  })
})

describe("describeHistory: one entry per Roles save", () => {
  const lookup: HistoryLookup = {
    staffNames: new Map([["owner", "Salma Abdallah"]]),
    roleNames: new Map([
      ["role-sec", "Primary Secretary"],
      ["role-acc", "Accountant"],
      ["role-adm", "Admissions Staff"],
    ]),
    permissionLabels: new Map([
      ["leads.view", "View applicants and their history"],
      ["leads.decline", "Decline applicants"],
      ["results.send", "Send interview results"],
    ]),
    managedPairs: new Map([["pair-old", { roleId: "role-sec", managedRoleId: "role-adm" }]]),
  }
  const base: AuditRow = {
    id: 1,
    table_name: "roles",
    row_id: "role-sec",
    action: "update",
    old_values: null,
    new_values: null,
    actor_kind: "staff",
    actor_staff_id: "owner",
    created_at: "2026-11-28T10:00:00Z",
  }
  const at = (row: Partial<AuditRow>): AuditRow => ({ ...base, ...row })

  it("keeps separate saves, other roles and rows from before transactions were recorded apart", () => {
    const rows = [
      at({ id: 32, new_values: { permissions: ["leads.view"] }, old_values: { permissions: [] }, transaction_id: 91 }),
      at({ id: 31, new_values: { permissions: [] }, old_values: { permissions: ["leads.view"] }, transaction_id: 90 }),
      at({ id: 30, row_id: "role-acc", new_values: { permissions: ["leads.view"] }, old_values: { permissions: [] }, transaction_id: 90 }),
      at({ id: 29, new_values: { permissions: ["leads.view"] }, old_values: { permissions: [] } }),
      at({ id: 28, new_values: { permissions: ["leads.view"] }, old_values: { permissions: [] } }),
    ]
    expect(describeHistory(rows, lookup).map((e) => e.id)).toEqual([32, 31, 30, 29, 28])
  })

  it("reads staff changes and invites as describeAuditRow does", () => {
    const staffRow = at({
      table_name: "staff_members",
      row_id: "owner",
      old_values: { active: true },
      new_values: { active: false },
      transaction_id: 95,
    })
    const invite = at({ table_name: null, row_id: null, action: "invite_sent", new_values: {}, transaction_id: 96 })
    expect(describeHistory([staffRow, invite], lookup)).toEqual([describeAuditRow(staffRow, lookup), describeAuditRow(invite, lookup)])
  })
})

describe("getStaffAdminHistory", () => {
  // A stand-in for the two audit reads: the newest rows up to the limit,
  // then, when the limit cut the list, the rest of every transaction in view.
  function fakeAudit(pages: AuditRow[][]) {
    const calls: Record<string, unknown>[] = []
    const from = vi.fn(() => {
      const query: Record<string, unknown> = {}
      calls.push(query)
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => ((query[column] = value), chain),
        in: (column: string, values: unknown) => ((query[column] = values), chain),
        // Leaves access requests out of the History (#619).
        or: (filter: string) => ((query.or = filter), chain),
        order: () => chain,
        limit: (n: number) => ((query.limit = n), Promise.resolve({ data: pages[calls.length - 1], error: null })),
        // The second read answers only the transactions it asked for.
        then: (resolve: (v: unknown) => void) => {
          const wanted = ([] as unknown[]).concat(query.transaction_id)
          resolve({ data: pages[calls.length - 1].filter((r) => wanted.includes(r.transaction_id)), error: null })
        },
      }
      return chain
    })
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null })
    return { client: { from, rpc } as unknown as SupabaseClient, calls }
  }

  const overview = {
    permissions: [{ name: "leads.view" as const, label: "View applicants and their history" }],
    roles: [
      { id: "role-sec", name: "Primary Secretary", permissions: [], retired: false, activeHolders: 0, manages: [] },
      { id: "role-acc", name: "Accountant", permissions: [], retired: false, activeHolders: 0, manages: [] },
      { id: "role-adm", name: "Admissions Staff", permissions: [], retired: false, activeHolders: 0, manages: [] },
    ],
    staff: [{ id: "owner", name: "Salma Abdallah", email: "s@example.test", roleId: "role-sec", active: true, invited: false }],
  }
  const row = (over: Partial<AuditRow>): AuditRow => ({
    id: 1,
    table_name: "role_managed_roles",
    row_id: "pair",
    action: "insert",
    old_values: null,
    new_values: { role_id: "role-sec", managed_role_id: "role-acc", active: true },
    actor_kind: "staff",
    actor_staff_id: "owner",
    created_at: "2026-11-28T10:00:00Z",
    transaction_id: 7,
    ...over,
  })

  it("reads the rest of a save the limit cut, so its entry lists every change", async () => {
    const newest = row({ id: 3, transaction_id: 8, table_name: "staff_members", row_id: "owner", action: "update", new_values: { active: true }, old_values: { active: false } })
    const cut = row({ id: 2 })
    const rest = [cut, row({ id: 1, new_values: { role_id: "role-sec", managed_role_id: "role-adm", active: true } })]
    const { client, calls } = fakeAudit([[newest, cut], rest])

    const history = await getStaffAdminHistory(client, overview, 2)
    expect(calls[1]).toMatchObject({ scope: "staff_admin", transaction_id: [8, 7] })
    // Access requests (#619) show on the Audit screen, not in this History.
    for (const call of calls) expect(call.or).toBe("table_name.is.null,table_name.neq.access_requests")
    expect(history.ok && history.data.map((entry) => entry.summary)).toEqual([
      "changed Salma Abdallah",
      "changed the role Primary Secretary",
    ])
    expect(history.ok && history.data[1].changes.map((change) => change.to)).toEqual(["added Accountant", "added Admissions Staff"])
  })
})
