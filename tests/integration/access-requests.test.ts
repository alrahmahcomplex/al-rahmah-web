import { randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Access requests, and the people who manage a role changing what it can do
// (school split part 5, #619; ADR 0003 amendment of 2026-12-03).

type Person = Awaited<ReturnType<typeof createThrowawayStaff>>

// A head whose role manages the asker's role. Each test makes its own.
async function headAndAsker(
  headPermissions: string[],
  askerPermissions: string[] = ["follow_ups.record"],
): Promise<{ head: Person; asker: Person; headClient: SupabaseClient; askerClient: SupabaseClient }> {
  const head = await createThrowawayStaff(headPermissions)
  const asker = await createThrowawayStaff(askerPermissions)
  await asSystem((sql) =>
    sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, asker.roleId]),
  )
  return { head, asker, headClient: await signedIn(head), askerClient: await signedIn(asker) }
}

function ask(client: SupabaseClient, needs: string[], page = "applicants") {
  return client.rpc("request_access", { page, needs })
}

function save(client: SupabaseClient, roleId: string, add: string[] = [], remove: string[] = [], addManaged: string[] = []) {
  return client.rpc("save_role_changes", {
    role_id: roleId,
    add_permissions: add,
    remove_permissions: remove,
    add_managed_role_ids: addManaged,
    remove_managed_role_ids: [],
  })
}

async function permissionsOf(roleId: string): Promise<string[]> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ permissions: string[] }>("select permissions from public.roles where id = $1", [roleId])
    return [...rows[0].permissions].sort()
  })
}

async function requestRows(staffId: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ id: string; state: string; needs: string[]; routed_to_role_id: string | null; decided_by: string | null }>(
      "select id, state, needs, routed_to_role_id, decided_by from public.access_requests where staff_id = $1 order by asked_at, id",
      [staffId],
    )
    return rows
  })
}

describe("row security on access_requests", () => {
  test("the asker reads their own, the person it was sent to reads it, nobody else does, and nobody writes", async () => {
    const { asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    await ask(askerClient, ["reports.view"])
    const [row] = await requestRows(asker.id)

    const read = async (client: SupabaseClient) => (await client.from("access_requests").select("id").eq("id", row.id)).data
    expect(await read(askerClient)).toEqual([{ id: row.id }])
    expect(await read(headClient)).toEqual([{ id: row.id }])
    expect(await read(await signedIn(MANAGER))).toEqual([])
    expect(await read(await signedIn(SUPER_ADMIN))).toEqual([])

    const write = await askerClient.from("access_requests").update({ state: "added" }).eq("id", row.id).select("id")
    expect(write.error).not.toBeNull()
    expect((await requestRows(asker.id))[0].state).toBe("waiting")
  })
})

describe("save_role_changes by someone who manages the role", () => {
  test("refuses, saving nothing, a permission their role doesn't hold, added or taken away", async () => {
    const { asker, headClient } = await headAndAsker(["leads.view", "school.primary"], ["leads.view", "school.primary", "follow_ups.record"])
    const before = await permissionsOf(asker.roleId)

    const added = await save(headClient, asker.roleId, ["reports.view"])
    expect(added.error?.message).toBe("permission_not_held")
    expect(JSON.parse(added.error!.details)).toEqual({ permissions: ["reports.view"] })
    const removed = await save(headClient, asker.roleId, [], ["follow_ups.record"])
    expect(removed.error?.message).toBe("permission_not_held")
    expect(
      (await headClient.rpc("set_role_permission", { role_id: asker.roleId, permission: "reports.view", granted: true })).error?.message,
    ).toBe("permission_not_held")
    expect(await permissionsOf(asker.roleId)).toEqual(before)
  })

  test("checks the final saved set, with the permissions a box selects or clears with it", async () => {
    // Taking away school-fee payments clears Record campus visits, which needs it.
    const { asker, headClient } = await headAndAsker(["payments.view", "school.primary"], ["payments.view", "visits.record", "school.primary"])
    const removed = await save(headClient, asker.roleId, [], ["payments.view"])
    expect(removed.error?.message).toBe("permission_not_held")
    expect(JSON.parse(removed.error!.details)).toEqual({ permissions: ["visits.record"] })

    // A head of the primary school gives that school, and not the other.
    const other = await headAndAsker(["leads.view", "school.primary"], ["follow_ups.record"])
    const secondary = await save(other.headClient, other.asker.roleId, ["school.secondary"])
    expect(secondary.error?.message).toBe("permission_not_held")
    expect(JSON.parse(secondary.error!.details)).toEqual({ permissions: ["school.secondary"] })
    expect(await permissionsOf(other.asker.roleId)).toEqual(["follow_ups.record", "leads.view"])
    expect((await save(other.headClient, other.asker.roleId, ["school.primary"])).error).toBeNull()
    expect(await permissionsOf(other.asker.roleId)).toEqual(["follow_ups.record", "leads.view", "school.primary"])
  })

  test("keeps the managed set, other roles and their own role the Super Admin's", async () => {
    const { head, asker, headClient } = await headAndAsker(["leads.view", "reports.view", "school.primary"])
    const stranger = await createThrowawayStaff(["follow_ups.record"])

    expect((await save(headClient, asker.roleId, [], [], [stranger.roleId])).error?.message).toBe("forbidden")
    expect((await save(headClient, stranger.roleId, ["reports.view"])).error?.message).toBe("forbidden")
    expect((await save(headClient, head.roleId, ["follow_ups.record"])).error?.message).toBe("forbidden")
    expect((await save(headClient, SUPER_ADMIN.roleId, ["reports.view"])).error?.message).toBe("forbidden")
    expect((await save(headClient, randomUUID(), ["reports.view"])).error?.message).toBe("forbidden")
    expect((await headClient.rpc("rename_role", { role_id: asker.roleId, name: `Renamed ${randomUUID().slice(0, 8)}` })).error?.message).toBe(
      "forbidden",
    )
    expect((await headClient.rpc("retire_role", { role_id: asker.roleId })).error?.message).toBe("forbidden")
    expect((await headClient.rpc("set_role_manages", { role_id: asker.roleId, managed_role_id: stranger.roleId, manages: true })).error?.message).toBe(
      "forbidden",
    )

    // A retired role they manage takes no change.
    const retired = await asSystem(async (sql) => {
      const role = await sql.query<{ id: string }>("insert into public.roles (name, permissions) values ($1, '{}') returning id", [
        `Retired ${randomUUID().slice(0, 8)}`,
      ])
      await sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, role.rows[0].id])
      await sql.query("update public.roles set retired = true where id = $1", [role.rows[0].id])
      return role.rows[0].id
    })
    expect((await save(headClient, retired, ["reports.view"])).error?.message).toBe("role_retired")
  })
})
