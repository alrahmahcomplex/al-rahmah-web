import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"

import { givablePermissions } from "@/app/staff/roles/access-requests"
import { ROLES_PAGE_HIDDEN_PERMISSIONS, SUPER_ADMIN_ONLY_PERMISSIONS } from "@/lib/permissions"
import { getStaffAndRoles } from "@/lib/services/staff-admin"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { SUPER_ADMIN } from "../support/fixtures"

// Delete records (#645, spec #644 decision 1): one permission, records.delete,
// that only the Super Admin gives to a role or takes away. Someone who
// manages a role can't change it, even when their own role holds it, and
// nobody asks for it through Request access.

type Person = Awaited<ReturnType<typeof createThrowawayStaff>>

// A head whose role manages another role. Each test makes its own.
async function headOf(headPermissions: string[], managedPermissions: string[] = ["follow_ups.record"]) {
  const head = await createThrowawayStaff(headPermissions)
  const managed = await createThrowawayStaff(managedPermissions)
  await asSystem((sql) =>
    sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, managed.roleId]),
  )
  return { head, managed, headClient: await signedIn(head) }
}

function save(client: SupabaseClient, roleId: string, add: string[] = [], remove: string[] = []) {
  return client.rpc("save_role_changes", {
    role_id: roleId,
    add_permissions: add,
    remove_permissions: remove,
    add_managed_role_ids: [],
    remove_managed_role_ids: [],
  })
}

async function permissionsOf(roleId: string): Promise<string[]> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ permissions: string[] }>("select permissions from public.roles where id = $1", [roleId])
    return rows[0].permissions
  })
}

describe("the Delete records permission", () => {
  test("is on the list, marked Super Admin only, and the app's list matches the database's", async () => {
    const rows = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ name: string; label: string; super_admin_only: boolean }>(
        "select name, label, super_admin_only from public.permissions where super_admin_only or name = 'records.delete' order by position",
      )
      return rows
    })
    expect(rows).toEqual([{ name: "records.delete", label: "Delete records", super_admin_only: true }])
    expect(rows.map((row) => row.name)).toEqual([...SUPER_ADMIN_ONLY_PERMISSIONS])
  })

  test("a head who holds it can't add it to a role they manage, or take it away", async () => {
    const { managed, headClient } = await headOf(["records.delete", "follow_ups.record", "results.send"])

    const added = await save(headClient, managed.roleId, ["records.delete"])
    expect(added.error?.message).toBe("super_admin_only")
    expect(JSON.parse(added.error?.details ?? "{}")).toEqual({ permissions: ["records.delete"] })
    // Not even beside a change they may make: the save is all or nothing.
    expect((await save(headClient, managed.roleId, ["results.send", "records.delete"])).error?.message).toBe("super_admin_only")
    expect(await permissionsOf(managed.roleId)).not.toContain("results.send")

    const oneBox = await headClient.rpc("set_role_permission", { role_id: managed.roleId, permission: "records.delete", granted: true })
    expect(oneBox.error?.message).toBe("super_admin_only")

    // The Super Admin gave it; the head can't take it away.
    const boss = await signedIn(SUPER_ADMIN)
    expect((await save(boss, managed.roleId, ["records.delete"])).error).toBeNull()
    expect((await save(headClient, managed.roleId, [], ["records.delete"])).error?.message).toBe("super_admin_only")
    expect(
      (await headClient.rpc("set_role_permission", { role_id: managed.roleId, permission: "records.delete", granted: false })).error?.message,
    ).toBe("super_admin_only")
    expect(await permissionsOf(managed.roleId)).toContain("records.delete")

    // Other boxes on that role are still theirs.
    expect((await save(headClient, managed.roleId, ["results.send"])).error).toBeNull()
    expect(await permissionsOf(managed.roleId)).toEqual(expect.arrayContaining(["records.delete", "results.send"]))
  })

  test("a head who lacks it is refused the same way, not as a permission they don't hold", async () => {
    const { managed, headClient } = await headOf(["follow_ups.record"])
    expect((await save(headClient, managed.roleId, ["records.delete"])).error?.message).toBe("super_admin_only")
  })

  test("the Super Admin adds it to a role and takes it away", async () => {
    const boss = await signedIn(SUPER_ADMIN)
    const role = await createThrowawayStaff(["follow_ups.record"])

    expect((await save(boss, role.roleId, ["records.delete"])).error).toBeNull()
    expect(await permissionsOf(role.roleId)).toContain("records.delete")
    expect((await boss.rpc("set_role_permission", { role_id: role.roleId, permission: "records.delete", granted: false })).error).toBeNull()
    expect(await permissionsOf(role.roleId)).not.toContain("records.delete")
    expect((await boss.rpc("set_role_permission", { role_id: role.roleId, permission: "records.delete", granted: true })).error).toBeNull()
    expect(await permissionsOf(role.roleId)).toContain("records.delete")
  })

  test("a signed-in staff member who isn't the Super Admin can't change it on a role by any other write", async () => {
    const { head, managed } = await headOf(["records.delete", "follow_ups.record"])

    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: await userIdOf(sql, head), role: "authenticated" })])
      await sql.query("savepoint s")
      await expect(
        sql.query("update public.roles set permissions = permissions || array['records.delete'] where id = $1", [managed.roleId]),
      ).rejects.toThrow("super_admin_only")
      await sql.query("rollback to savepoint s")
      await expect(
        sql.query("insert into public.roles (name, permissions) values ('Made by a head', array['records.delete'])"),
      ).rejects.toThrow("super_admin_only")
    })

    // A migration or the secret key, with no staff session, still may.
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.roles set permissions = permissions || array['records.delete'] where id = $1", [managed.roleId])
    })
  })

  test("can't be asked for through Request access", async () => {
    const { head } = await headOf(["follow_ups.record"])
    const asker = await signedIn(head)
    const { error } = await asker.rpc("request_access", { page: "applicants", needs: ["records.delete"] })
    expect(error?.message).toBe("unknown_permission")
    expect((await asker.rpc("request_access", { page: "applicants", needs: ["results.send", "records.delete"] })).error?.message).toBe(
      "unknown_permission",
    )
  })

  test("shows on the Roles page to the Super Admin alone (#648)", async () => {
    expect(ROLES_PAGE_HIDDEN_PERMISSIONS).toContain("audit.view")
    expect(ROLES_PAGE_HIDDEN_PERMISSIONS).not.toContain("records.delete")
    const overview = await getStaffAndRoles(await signedIn(SUPER_ADMIN))
    if (!overview.ok) throw new Error(overview.error)
    const names = overview.data.permissions.map((p) => p.name)
    expect(names).toContain("records.delete")
    expect(names).toContain("results.send")
    // Someone who manages a role, even one whose own role holds it, never sees the box.
    expect(givablePermissions(names, { superAdmin: false, permissions: names }, [])).not.toContain("records.delete")
  })
})

async function userIdOf(sql: Parameters<Parameters<typeof inRolledBackTransaction>[0]>[0], person: Person): Promise<string> {
  const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [person.id])
  if (!rows[0]?.user_id) throw new Error(`${person.name} has no login`)
  return rows[0].user_id
}
