import { randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { roleTemplate } from "@/lib/role-templates"
import { readAuditEntries } from "@/lib/services/system-audit"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn, withoutLockWaits } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN, type FixtureStaff } from "../support/fixtures"

// Roles v2 (#241): the Super Admin makes every role from a template and
// alone changes roles; a role's managed set decides whose staff its holders
// manage. Each template role that manages anyone is tested here as its
// holder: the seeded Admissions Manager over Admissions Staff, and a Head
// Accountant and an Administrator made from their templates for this file.

// supabase/seeds/00_base.sql recreates these under fixed ids.
const ROLE = {
  admissionsStaff: "7e000000-0000-4000-8000-000000000001",
  admissionsManager: "7e000000-0000-4000-8000-000000000002",
  accountant: "7e000000-0000-4000-8000-000000000003",
}
const SECOND_MANAGER_ID = "a1a1a1a1-0000-4000-8000-000000000002"

const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`
const newEmail = () => `roles-v2-${randomUUID().slice(0, 8)}@example.test`

type Person = FixtureStaff & { roleId: string }


async function superAdmin(): Promise<SupabaseClient> {
  return signedIn(SUPER_ADMIN)
}

// A role made by the Super Admin from `template`, under a name of its own so
// runs never collide, managing the given roles.
async function fromTemplate(template: string, manages: string[]): Promise<string> {
  const { data, error } = await (await superAdmin()).rpc("create_role", {
    name: unique(template),
    permissions: roleTemplate(template)!.permissions,
    manages,
    managed_by: [],
  })
  if (error) throw new Error(`Could not create ${template}: ${error.message}`)
  return data.id
}

function code(result: { error: { message: string } | null }): string | null {
  return result.error?.message ?? null
}

let headAccountantRole: string
let administratorRole: string
let headAccountant: Person
let administrator: Person

beforeAll(async () => {
  // A role has one managing role (#615). An earlier run on this database
  // left its own Head Accountant and Administrator managing the seeded
  // roles; let go of them so this run's may.
  await asSystem((sql) =>
    withoutLockWaits(sql, "update public.role_managed_roles set active = false where active and managed_role_id = any ($1)", [
      [ROLE.accountant, ROLE.admissionsManager],
    ]),
  )
  headAccountantRole = await fromTemplate("Head Accountant", [ROLE.accountant])
  administratorRole = await fromTemplate("Administrator", [ROLE.admissionsManager, headAccountantRole])
  headAccountant = await createThrowawayStaff([], { onRole: headAccountantRole })
  administrator = await createThrowawayStaff([], { onRole: administratorRole })
})

// Someone who manages a role may also change its permissions, with what
// their own role holds (#619); every other role write stays the Super Admin's.
describe("only the Super Admin changes roles", () => {
  const writes = (role: string): [string, Record<string, unknown>][] => [
    ["create_role", { name: unique("Refused") }],
    ["create_role", { name: unique("Refused"), permissions: ["leads.view"], manages: [role] }],
    ["rename_role", { role_id: role, name: unique("Renamed") }],
    ["set_role_permission", { role_id: role, permission: "leads.view", granted: true }],
    ["retire_role", { role_id: role }],
    ["reactivate_role", { role_id: role }],
    ["set_role_manages", { role_id: role, managed_role_id: ROLE.accountant, manages: true }],
  ]

  test("every role write is forbidden to each template role's holder, the Administrator and the Admissions Manager included", async () => {
    const target = await fromTemplate("Accountant", [])
    for (const person of [MANAGER, ADMISSIONS, ACCOUNTANT, headAccountant, administrator]) {
      const client = await signedIn(person)
      for (const [fn, args] of writes(target)) {
        expect(code(await client.rpc(fn, args)), `${person.roleName}: ${fn}`).toBe("forbidden")
      }
      // The Admissions Manager role is no different. The Administrator manages
      // it, so may give it only what their own role holds (#619).
      expect(
        code(await client.rpc("set_role_permission", { role_id: ROLE.admissionsManager, permission: "payments.record", granted: true })),
        person.roleName,
      ).toBe(person === administrator ? "permission_not_held" : "forbidden")
    }
  })
})

describe("the Admissions Manager manages Admissions Staff", () => {
  test("is forbidden to invite an Accountant, to touch an Accountant, or to move anyone out of the set", async () => {
    const client = await signedIn(MANAGER)
    const accountant = await createThrowawayStaff([], { onRole: ROLE.accountant })
    const staff = await createThrowawayStaff([], { onRole: ROLE.admissionsStaff })

    expect(code(await client.rpc("invite_staff_member", { full_name: "Out Of Set", email: newEmail(), role_id: ROLE.accountant }))).toBe("forbidden")
    expect(code(await client.rpc("invite_staff_member", { full_name: "Out Of Set", email: newEmail(), role_id: ROLE.admissionsManager }))).toBe("forbidden")
    expect(code(await client.rpc("deactivate_staff_member", { staff_id: accountant.id }))).toBe("forbidden")
    expect(code(await client.rpc("reactivate_staff_member", { staff_id: accountant.id }))).toBe("forbidden")
    expect(code(await client.rpc("correct_staff_name", { staff_id: accountant.id, full_name: "Changed" }))).toBe("forbidden")
    expect(code(await client.rpc("assign_staff_role", { staff_id: accountant.id, role_id: ROLE.admissionsStaff }))).toBe("forbidden")
    expect(code(await client.rpc("assign_staff_role", { staff_id: staff.id, role_id: ROLE.accountant }))).toBe("forbidden")
    expect(code(await client.rpc("assign_staff_role", { staff_id: staff.id, role_id: ROLE.admissionsManager }))).toBe("forbidden")
    expect(code(await client.rpc("assign_staff_role", { staff_id: SECOND_MANAGER_ID, role_id: ROLE.admissionsStaff }))).toBe("forbidden")

    const { rows } = await inRolledBackTransaction((sql) =>
      sql.query("select id, role_id, active from public.staff_members where id = any ($1) order by id", [[accountant.id, staff.id]]),
    )
    expect(rows).toEqual(
      [
        { id: accountant.id, role_id: ROLE.accountant, active: true },
        { id: staff.id, role_id: ROLE.admissionsStaff, active: true },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    )
  })

  test("loses the set the moment the Super Admin takes the role out of it", async () => {
    // The seeded Admissions Staff already has its manager, so this manager
    // gets an Admissions Staff role of its own.
    const staffRole = await fromTemplate("Admissions Staff", [])
    const managerRole = await fromTemplate("Admissions Manager", [staffRole])
    const manager = await createThrowawayStaff([], { onRole: managerRole })
    const client = await signedIn(manager)
    const invite = () => client.rpc("invite_staff_member", { full_name: "Live Check", email: newEmail(), role_id: staffRole })
    expect(code(await invite())).toBeNull()

    expect(code(await (await superAdmin()).rpc("set_role_manages", { role_id: managerRole, managed_role_id: staffRole, manages: false }))).toBeNull()
    // The set is now empty, so they manage nobody at all.
    expect(code(await invite())).toBe("not_permitted")
  })
})

describe("an Administrator manages Managers and Head Accountants, never roles", () => {
  // Their own rows and their managed staff's, through audit_entries alone (audit-for-managers.test.ts).
  test("reads the audit only through the Audit page", async () => {
    const client = await signedIn(administrator)
    expect((await client.from("audit_log").select("id").limit(5)).data).toEqual([])
    expect((await readAuditEntries(client, { limit: 1 })).ok).toBe(true)
  })
})

// A Manager who types an email already on staff learns who holds it only if
// they manage that person's role (#241 review); anyone else's is just in use
// (#250).
describe("an invite never names someone outside the caller's managed set", () => {
  test("an Accountant's email, invited into Admissions Staff by the Manager, is in use with no name or status", async () => {
    const { error } = await (await signedIn(MANAGER)).rpc("invite_staff_member", {
      full_name: "Same Email",
      email: ACCOUNTANT.email.toUpperCase(),
      role_id: ROLE.admissionsStaff,
    })
    expect(error?.message).toBe("email_in_use")
    expect(JSON.parse(error?.details ?? "{}")).toEqual({ email: ACCOUNTANT.email })
  })

  test("losing a race to an Accountant's record with the same email is in use too, with no name", async () => {
    const email = newEmail()
    const first = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    const manager = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await first.connect()
    await manager.connect()
    try {
      // The Accountant's record is written and not yet committed...
      const firstPid = (await first.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid
      const managerPid = (await manager.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid
      await first.query("begin")
      await first.query("select public.set_audit_actor('system')")
      await first.query("insert into public.staff_members (full_name, email, role_id) values ('Racing Accountant', $1, $2)", [
        email,
        ROLE.accountant,
      ])

      // ...so the Manager's invite finds nobody, then waits on the first
      // transaction's login-email lock, and its insert then hits the unique email.
      await manager.query("set statement_timeout = '15s'")
      await manager.query("begin")
      await manager.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: "11111111-1111-4111-8111-111111111111", role: "authenticated" }),
      ])
      const invite = manager
        .query("select public.invite_staff_member('Racing Invitee', $1, $2)", [email, ROLE.admissionsStaff])
        .then(
          () => null,
          (error: { message: string; detail?: string }) => error,
        )
      // Wait until the invite is blocked by the first transaction itself, so
      // it is the unique index, not the first lookup, that refuses it. A lock
      // wait on anything else does not count.
      await expect
        .poll(async () =>
          inRolledBackTransaction(async (sql) =>
            (
              await sql.query<{ blocked: boolean }>("select $1::int = any (pg_blocking_pids($2::int)) as blocked", [firstPid, managerPid])
            ).rows[0].blocked,
          ),
        )
        .toBe(true)
      await first.query("commit")

      const error = await invite
      expect(error?.message).toBe("email_in_use")
      expect(JSON.parse(error?.detail ?? "{}")).toEqual({ email })
    } finally {
      await first.query("rollback").catch(() => {})
      await manager.query("rollback").catch(() => {})
      await first.end()
      await manager.end()
    }
  })
})

describe("a role with no managed set", () => {
  test("manages nobody: every staff write is not_permitted", async () => {
    const client = await signedIn(ACCOUNTANT)
    const target = await createThrowawayStaff([], { onRole: ROLE.accountant })
    expect(code(await client.rpc("invite_staff_member", { full_name: "Nobody", email: newEmail(), role_id: ROLE.accountant }))).toBe("not_permitted")
    expect(code(await client.rpc("deactivate_staff_member", { staff_id: target.id }))).toBe("not_permitted")
    expect(code(await client.rpc("resendable_invite", { staff_id: target.id }))).toBe("not_permitted")
    expect((await client.rpc("invited_staff_members")).data).toEqual([])
  })
})

// Each refusal on a connection of its own, as service_role: the secret key's
// writes run as that role, which may not execute super_admin_role_id() or
// is_super_admin(), and a shared connection once hid such a bug (#237).
describe("the refusals under the secret key, each on a fresh connection", () => {
  async function asServiceRole(statement: string, params: unknown[] = []): Promise<string> {
    const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await sql.connect()
    try {
      await sql.query("begin")
      await sql.query("set local role service_role")
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(statement, params)
      return "accepted"
    } catch (error) {
      return (error as Error).message
    } finally {
      await sql.query("rollback").catch(() => {})
      await sql.end()
    }
  }

  test("create_role is refused with forbidden", async () => {
    expect(await asServiceRole("select public.create_role('Service role')", [])).toBe("forbidden")
  })
})
