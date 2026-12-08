import { randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { PERMISSIONS } from "@/lib/permissions"
import { ROLE_TEMPLATES } from "@/lib/role-templates"

import {
  anonClient,
  asSystem,
  createThrowawayStaff,
  inRolledBackTransaction,
  secretClient,
  signedIn,
  TEST_CAPTCHA_TOKEN,
} from "../support/db"
import { ACCOUNTANT, ADMISSIONS, DEACTIVATED, MANAGER, RETIRED_ROLE, SUPER_ADMIN, type FixtureStaff } from "../support/fixtures"

// What staff, roles and the audit log allow, tested through the same doors a
// user, a server or an operator would use. See tests/support/db.ts.

async function hasPermission(person: FixtureStaff, permission: string) {
  const { data, error } = await (await signedIn(person)).rpc("has_permission", { permission })
  expect(error).toBeNull()
  return data
}

describe("permissions and roles", () => {
  test("everyone but the Super Admin reads the list without audit.view (#237)", async () => {
    for (const person of [MANAGER, ADMISSIONS, ACCOUNTANT]) {
      const { data } = await (await signedIn(person)).from("permissions").select("name").order("position")
      expect(data?.map((p) => p.name), person.name).toEqual(PERMISSIONS.filter((p) => p !== "audit.view"))
    }
  })

  // The Super Admin (#237) answers true for every permission, including a
  // name no migration has added yet, so a later migration grants nothing.
  test("has_permission('permission.added_later') is true for the Super Admin", async () => {
    expect(await hasPermission(SUPER_ADMIN, "permission.added_later")).toBe(true)
  })

  test("a deactivated staff member reads no roles and not even their own record", async () => {
    const client = await signedIn(DEACTIVATED)

    expect((await client.from("roles").select("id")).data).toEqual([])
    expect((await client.from("staff_members").select("id")).data).toEqual([])
  })

  test("the Manager reads their own record and the Admissions Staff they manage, deactivated ones included (#241)", async () => {
    const { data } = await (await signedIn(MANAGER)).from("staff_members").select("id")
    const ids = data?.map((row) => row.id) ?? []

    for (const person of [MANAGER, ADMISSIONS, DEACTIVATED]) expect(ids).toContain(person.id)
    for (const person of [ACCOUNTANT, RETIRED_ROLE, SUPER_ADMIN]) expect(ids).not.toContain(person.id)
  })

  test("has_permission turns false on the next request after deactivation", async () => {
    const person = await createThrowawayStaff(["leads.view"])
    const client = await signedIn(person)
    expect((await client.rpc("has_permission", { permission: "leads.view" })).data).toBe(true)

    await asSystem((sql) => sql.query("update public.staff_members set active = false where id = $1", [person.id]))

    expect((await client.rpc("has_permission", { permission: "leads.view" })).data).toBe(false)
  })

  test("has_permission follows a change to the role's permissions on the next request", async () => {
    const person = await createThrowawayStaff(["leads.view", "follow_ups.record"])
    const client = await signedIn(person)
    expect((await client.rpc("has_permission", { permission: "payments.view" })).data).toBe(false)

    await asSystem((sql) =>
      sql.query("update public.roles set permissions = array['payments.view'] where id = $1", [person.roleId]),
    )

    expect((await client.rpc("has_permission", { permission: "payments.view" })).data).toBe(true)
    expect((await client.rpc("has_permission", { permission: "follow_ups.record" })).data).toBe(false)
  })
})

describe("accounts", () => {
  test("public sign-up is refused", async () => {
    // With a valid CAPTCHA token, so the refusal is sign-ups being off, not the check.
    const { data, error } = await anonClient().auth.signUp({
      email: "stranger@example.test",
      password: "fixture-password",
      options: { captchaToken: TEST_CAPTCHA_TOKEN },
    })

    expect(error?.code).toBe("signup_disabled")
    expect(data.user).toBeNull()
  })

  test("no account can be created for an email with no staff record, even with the secret key", async () => {
    const { data, error } = await secretClient().auth.admin.createUser({
      email: `stranger-${randomUUID().slice(0, 8)}@example.test`,
      password: "fixture-password",
      email_confirm: true,
    })

    expect(error).not.toBeNull()
    expect(data.user).toBeNull()
  })

  test("no account can be created for a deactivated staff member", async () => {
    const email = `withdrawn-${randomUUID().slice(0, 8)}@example.test`
    await asSystem((sql) =>
      sql.query(
        `insert into public.staff_members (full_name, email, role_id, active)
         select 'Withdrawn invite', $1, id, false from public.roles where name = 'Admissions Staff'`,
        [email],
      ),
    )

    const { error } = await secretClient().auth.admin.createUser({ email, password: "fixture-password" })

    expect(error).not.toBeNull()
  })
})

describe("audit log", () => {
  test("an audited write with no actor is refused", async () => {
    await inRolledBackTransaction(async (sql) => {
      await expect(
        sql.query("update public.staff_members set full_name = 'Nobody knows' where id = $1", [ADMISSIONS.id]),
      ).rejects.toThrow("no_audit_actor")
    })
  })

  test("a write under a staff session names that staff member as the actor", async () => {
    await inRolledBackTransaction(async (sql) => {
      const { rows: users } = await sql.query("select user_id from public.staff_members where id = $1", [MANAGER.id])
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: users[0].user_id, role: "authenticated" }),
      ])
      await sql.query("update public.staff_members set full_name = 'Corrected Name' where id = $1", [ADMISSIONS.id])

      const { rows } = await sql.query(
        "select actor_kind, actor_staff_id from public.audit_log where row_id = $1 and created_at >= now()",
        [ADMISSIONS.id],
      )
      expect(rows).toEqual([{ actor_kind: "staff", actor_staff_id: MANAGER.id }])
    })
  })

  test("audit_log refuses UPDATE, DELETE and INSERT with the secret key", async () => {
    const secret = secretClient()
    const { data: rows } = await secret.from("audit_log").select("id").limit(1)
    const id = rows?.[0]?.id
    expect(id).toBeDefined()

    expect((await secret.from("audit_log").update({ action: "tampered" }).eq("id", id)).error).not.toBeNull()
    expect((await secret.from("audit_log").delete().eq("id", id)).error).not.toBeNull()
    expect(
      (
        await secret
          .from("audit_log")
          .insert({ action: "forged", scope: "staff_admin", actor_kind: "system" })
      ).error,
    ).not.toBeNull()

    const { data: after } = await secret.from("audit_log").select("action").eq("id", id)
    expect(after?.[0]?.action).not.toBe("tampered")
  })

  test("audit rows are readable only by the Super Admin, in every scope (#237)", async () => {
    const marker = `scope-probe-${randomUUID().slice(0, 8)}`
    await asSystem((sql) =>
      sql.query(
        `insert into public.audit_log (action, scope, actor_kind)
         values ($1, 'lead', 'system'), ($1, 'payment', 'system'), ($1, 'staff_admin', 'system')`,
        [marker],
      ),
    )
    const paymentsOnly = await createThrowawayStaff(["payments.view"])

    async function scopesSeenBy(person: { email: string; password: string }) {
      const { data } = await (await signedIn(person)).from("audit_log").select("scope").eq("action", marker)
      return (data ?? []).map((row) => row.scope).sort()
    }

    expect(await scopesSeenBy(SUPER_ADMIN)).toEqual(["lead", "payment", "staff_admin"])
    expect(await scopesSeenBy(MANAGER)).toEqual([])
    expect(await scopesSeenBy(ADMISSIONS)).toEqual([])
    expect(await scopesSeenBy(ACCOUNTANT)).toEqual([])
    expect(await scopesSeenBy(paymentsOnly)).toEqual([])
    expect(await scopesSeenBy(DEACTIVATED)).toEqual([])
  })
})

// Roles v2 (#241): only the Super Admin changes roles, and does each change.
// The refusals for everyone else are in tests/integration/roles-v2.test.ts
// and the api-surface test.
describe("the Super Admin changes every role", () => {
  const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`

  test("creates a role from each template in one call, with its permissions and managed set", async () => {
    const client = await signedIn(SUPER_ADMIN)
    const made: Record<string, string> = {}
    for (const template of ROLE_TEMPLATES) {
      const manages = template.manages.map((name) => made[name])
      const { data, error } = await client.rpc("create_role", {
        name: unique(template.name),
        permissions: template.permissions,
        manages,
        managed_by: [],
      })
      expect(error, template.name).toBeNull()
      made[template.name] = data.id
    }

    const { rows } = await inRolledBackTransaction((sql) =>
      sql.query<{ id: string; permissions: string[]; manages: string[] }>(
        `select r.id, r.permissions,
                array(select m.managed_role_id::text from public.role_managed_roles m where m.role_id = r.id and m.active order by 1) as manages
         from public.roles r where r.id = any ($1)`,
        [Object.values(made)],
      ),
    )
    for (const template of ROLE_TEMPLATES) {
      const row = rows.find((r) => r.id === made[template.name])!
      expect(row.permissions, template.name).toEqual([...template.permissions].sort())
      expect(row.manages, template.name).toEqual(template.manages.map((name) => made[name]).sort())
    }
  })
})
