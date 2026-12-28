import { randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { getLeadHistory } from "@/lib/services/audit"
import { getResultReleases } from "@/lib/services/result-release"
import { getStaffAdminHistory, getStaffAndRoles } from "@/lib/services/staff-admin"
import { readAuditEntries } from "@/lib/services/system-audit"

import { asSystem, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// The Super Admin (#237): a role that exists only through a migration, holds
// every permission, never appears on any reader, and alone reads the audit
// history. The freeze itself is recorded in api-surface.test.ts; the
// permission answers in staff-rbac.test.ts.

const SEEDED_ROLES = [MANAGER, ADMISSIONS, ACCOUNTANT]
// Applied, with its creation in the audit log (supabase/seeds/00_base.sql).
const SEEDED_LEAD = { id: "1ead0000-0000-4000-8000-000000000001", admissionNumber: "ADMSN-90001" }

function newEmail() {
  return `super-admin-${randomUUID().slice(0, 8)}@example.test`
}

// A seeded interview; the permission check answers before anything is read.
const SEEDED_INTERVIEW = "1e7e0000-0000-4000-8000-000000000501"

async function roleId(name: string): Promise<string> {
  return asSystem(async (sql) => (await sql.query<{ id: string }>("select id from public.roles where name = $1", [name])).rows[0].id)
}

describe("the Super Admin is invisible", () => {
  test("an administrator reads no row of the holder, while the holder reads their own", async () => {
    const asManager = await (await signedIn(MANAGER)).from("staff_members").select("id").eq("id", SUPER_ADMIN.id)
    expect(asManager.data).toEqual([])
    const asHolder = await (await signedIn(SUPER_ADMIN)).from("staff_members").select("id, full_name").eq("id", SUPER_ADMIN.id)
    expect(asHolder.data).toEqual([{ id: SUPER_ADMIN.id, full_name: SUPER_ADMIN.name }])
  })

  test("every staff write a Manager aims at the holder or the role is not_found", async () => {
    const client = await signedIn(MANAGER)
    const managerRole = await roleId("Admissions Manager")
    const calls: [string, Record<string, unknown>, string][] = [
      ["assign_staff_role", { staff_id: SUPER_ADMIN.id, role_id: managerRole }, "not_found"],
      ["assign_staff_role", { staff_id: ADMISSIONS.id, role_id: SUPER_ADMIN.roleId }, "not_found"],
      ["deactivate_staff_member", { staff_id: SUPER_ADMIN.id }, "not_found"],
      ["reactivate_staff_member", { staff_id: SUPER_ADMIN.id }, "not_found"],
      ["correct_staff_name", { staff_id: SUPER_ADMIN.id, full_name: "Someone Else" }, "not_found"],
      ["resendable_invite", { staff_id: SUPER_ADMIN.id }, "not_found"],
      ["invite_staff_member", { full_name: "Into Super Admin", email: newEmail(), role_id: SUPER_ADMIN.roleId }, "not_found"],
      ["invite_staff_member", { full_name: "Same Email", email: SUPER_ADMIN.email, role_id: await roleId("Admissions Staff") }, "email_in_use"],
      // Role writes are the Super Admin's alone (#241), so a Manager is
      // refused before the role is even looked up.
      ["rename_role", { role_id: SUPER_ADMIN.roleId, name: "Renamed" }, "forbidden"],
      ["set_role_permission", { role_id: SUPER_ADMIN.roleId, permission: "leads.view", granted: false }, "forbidden"],
      ["retire_role", { role_id: SUPER_ADMIN.roleId }, "forbidden"],
      ["reactivate_role", { role_id: SUPER_ADMIN.roleId }, "forbidden"],
      ["set_role_manages", { role_id: managerRole, managed_role_id: SUPER_ADMIN.roleId, manages: true }, "forbidden"],
    ]
    for (const [fn, args, code] of calls) {
      const { error } = await client.rpc(fn, args)
      expect(error?.message, `${fn} ${JSON.stringify(args)}`).toBe(code)
      // No name or role reaches the caller.
      expect(error?.details ?? "", fn).not.toContain(SUPER_ADMIN.name)
    }
  })

  test("audit.view reads as an unknown permission on any role", async () => {
    const client = await signedIn(SUPER_ADMIN)
    const created = await client.rpc("create_role", { name: `Audit probe ${randomUUID().slice(0, 8)}` })
    expect(created.error).toBeNull()
    const { error } = await client.rpc("set_role_permission", { role_id: created.data.id, permission: "audit.view", granted: true })
    expect(error?.message).toBe("unknown_permission")
    const withIt = await client.rpc("create_role", { name: `Audit probe ${randomUUID().slice(0, 8)}`, permissions: ["audit.view"] })
    expect(withIt.error?.message).toBe("unknown_permission")
  })
})

describe("an inactive Super Admin", () => {
  // Lifts the freeze inside a rolled-back transaction, as only a migration
  // could, then asks has_permission as the holder. Replica mode skips the
  // refusal triggers for this transaction only. ALTER TABLE ... DISABLE
  // TRIGGER would take an ACCESS EXCLUSIVE lock on both tables and deadlock
  // with test files writing to them in parallel (#245).
  async function answerWhen(change: string): Promise<boolean[]> {
    return inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("set local session_replication_role = replica")
      await sql.query(change)
      await sql.query("set local session_replication_role = origin")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: SUPER_ADMIN.userId, role: "authenticated" })])
      await sql.query("set local role authenticated")
      const { rows } = await sql.query<{ a: boolean; b: boolean }>(
        "select public.has_permission('leads.view') as a, public.has_permission('permission.added_later') as b",
      )
      return [rows[0].a, rows[0].b]
    })
  }

  test("a deactivated holder is refused every permission", async () => {
    expect(await answerWhen(`update public.staff_members set active = false where id = '${SUPER_ADMIN.id}'`)).toEqual([false, false])
  })
})

describe("the audit history is the Super Admin's", () => {
  // The Audit page itself is open to a role that manages another (audit-for-managers.test.ts).
  test("each seeded role is refused every other audit read, and the Audit page when it manages no one", async () => {
    for (const person of SEEDED_ROLES) {
      const client = await signedIn(person)
      expect((await client.from("audit_log").select("id").limit(5)).data, person.roleName).toEqual([])
      expect(await getLeadHistory(client, SEEDED_LEAD.id), person.roleName).toEqual({ ok: false, error: "forbidden" })
      const page = await readAuditEntries(client, { limit: 1 })
      expect(page.ok ? "read" : page.error, person.roleName).toBe(person === MANAGER ? "read" : "forbidden")
      const overview = await getStaffAndRoles(client)
      if (!overview.ok) throw new Error("Staff and roles could not be read")
      expect(await getStaffAdminHistory(client, overview.data), person.roleName).toEqual({ ok: false, error: "forbidden" })
      expect(await getResultReleases(client, SEEDED_INTERVIEW), person.roleName).toEqual({ ok: false, error: "forbidden" })
      expect((await client.from("agent_status_changes").select("id").limit(5)).data, person.roleName).toEqual([])
    }
  })
})
