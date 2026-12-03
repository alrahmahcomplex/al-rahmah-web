import { randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"

import { getBellCounts } from "@/lib/services/bell-counts"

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

async function waitingFor(client: SupabaseClient): Promise<{ id: string; staff_id: string; full_name: string; needs: string[]; page: string }[]> {
  const { data, error } = await client.rpc("waiting_access_requests")
  if (error) throw new Error(error.message)
  return data
}

async function mine(client: SupabaseClient) {
  const { data, error } = await client.rpc("my_access_request").maybeSingle<{
    id: string
    state: string
    page: string
    needs: string[]
    decided_by_name: string | null
    decided_at: string | null
    sent_to: string[]
  }>()
  if (error) throw new Error(error.message)
  return data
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

describe("asking for access", () => {
  test("goes to the people in the managing role when it holds something asked for, with one waiting request a person", async () => {
    const { head, asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    const admin = await signedIn(SUPER_ADMIN)

    const sent = await ask(askerClient, ["reports.view", "follow_ups.record"])
    expect(sent.error).toBeNull()
    expect(sent.data.to).toEqual([head.name])

    // Only what the role lacks is kept.
    const [row] = await requestRows(asker.id)
    expect(row).toMatchObject({ state: "waiting", needs: ["reports.view"], routed_to_role_id: head.roleId })
    expect(await waitingFor(headClient)).toEqual([
      expect.objectContaining({ id: row.id, staff_id: asker.id, full_name: asker.name, needs: ["reports.view"], page: "applicants" }),
    ])
    expect((await waitingFor(admin)).map((q) => q.id)).not.toContain(row.id)
    expect(await mine(askerClient)).toMatchObject({ id: row.id, state: "waiting", sent_to: [head.name], decided_by_name: null })

    // The bell counts it for the head.
    expect(await getBellCounts(headClient)).toMatchObject({ ok: true, data: { accessRequests: 1 } })

    // Asking again, from another page, merges into it and is sent again.
    expect((await ask(askerClient, ["leads.export"], "home")).error).toBeNull()
    const rows = await requestRows(asker.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: row.id, state: "waiting", needs: ["leads.export", "reports.view"], routed_to_role_id: head.roleId })
    expect((await waitingFor(headClient))[0]).toMatchObject({ page: "home" })
  })

  test("goes to the Super Admin when the managing role holds nothing asked for, or no role manages the asker's", async () => {
    const { head, asker, headClient, askerClient } = await headAndAsker(["leads.view"])
    const admin = await signedIn(SUPER_ADMIN)

    const sent = await ask(askerClient, ["leads.export"])
    expect(sent.data.to).toEqual([SUPER_ADMIN.name])
    const [row] = await requestRows(asker.id)
    expect(row.routed_to_role_id).toBeNull()
    expect(await waitingFor(headClient)).toEqual([])
    expect((await waitingFor(admin)).map((q) => q.id)).toContain(row.id)
    expect(head.roleId).not.toBe(asker.roleId)

    const loner = await createThrowawayStaff(["follow_ups.record"])
    const lonerClient = await signedIn(loner)
    expect((await lonerClient.rpc("access_request_receivers", { needs: ["reports.view"] })).data).toEqual([SUPER_ADMIN.name])
    expect((await ask(lonerClient, ["reports.view"])).data.to).toEqual([SUPER_ADMIN.name])
  })

  test("goes to a head of one school for a permission or the school it holds, and to the Super Admin for the other school", async () => {
    const head = ["payments.view", "school.primary"]
    const payments = await headAndAsker(head)
    expect((await ask(payments.askerClient, ["payments.view"])).data.to).toEqual([payments.head.name])
    expect((await requestRows(payments.asker.id))[0].routed_to_role_id).toBe(payments.head.roleId)

    const primary = await headAndAsker(head)
    expect((await ask(primary.askerClient, ["school.primary"])).data.to).toEqual([primary.head.name])

    const secondary = await headAndAsker(head)
    expect((await ask(secondary.askerClient, ["school.secondary"])).data.to).toEqual([SUPER_ADMIN.name])
    expect((await requestRows(secondary.asker.id))[0].routed_to_role_id).toBeNull()
  })

  test("waits for the Super Admin once nobody in the role it went to can answer it", async () => {
    const { head, asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    const admin = await signedIn(SUPER_ADMIN)
    expect((await ask(askerClient, ["reports.view"])).data.to).toEqual([head.name])
    const [row] = await requestRows(asker.id)
    expect((await waitingFor(admin)).map((q) => q.id)).not.toContain(row.id)

    // The head leaves the staff.
    await asSystem((sql) => sql.query("update public.staff_members set active = false where id = $1", [head.id]))
    expect(await waitingFor(headClient)).toEqual([])
    expect((await waitingFor(admin)).map((q) => q.id)).toContain(row.id)
    expect(await mine(askerClient)).toMatchObject({ id: row.id, state: "waiting", sent_to: [SUPER_ADMIN.name] })
  })

  // Part 6a (#621): every page that shows the No access state may ask.
  test("is taken from each page that shows No access", async () => {
    for (const page of ["applicants", "family", "home", "interviews", "follow_ups", "re_applications"]) {
      const asker = await createThrowawayStaff(["follow_ups.record"])
      const sent = await ask(await signedIn(asker), ["reports.view"], page)
      expect(sent.error, page).toBeNull()
      expect((await requestRows(asker.id)).map((row) => row.state), page).toEqual(["waiting"])
    }
  })

  test("refuses what it can't send", async () => {
    const asker = await createThrowawayStaff(["leads.view", "follow_ups.record"])
    const client = await signedIn(asker)
    expect((await ask(client, ["follow_ups.record"])).error?.message).toBe("nothing_needed")
    expect((await ask(client, ["reports.view"], "seats")).error?.message).toBe("unknown_page")
    expect((await ask(client, ["reports.view"], "reports")).error?.message).toBe("unknown_page")
    expect((await ask(client, ["audit.view"])).error?.message).toBe("unknown_permission")
    expect((await ask(client, ["everything"])).error?.message).toBe("unknown_permission")
    expect((await ask(client, [])).error?.message).toBe("unknown_permission")
    expect((await ask(await signedIn(SUPER_ADMIN), ["reports.view"])).error?.message).toBe("forbidden")
    expect(await requestRows(asker.id)).toEqual([])
  })

  test("a request whose asker has moved to another role waits for nobody, and the next ask replaces it", async () => {
    const { asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    await ask(askerClient, ["reports.view"])
    const other = await createThrowawayStaff(["leads.view"])
    await asSystem((sql) => sql.query("update public.staff_members set role_id = $1 where id = $2", [other.roleId, asker.id]))

    expect(await waitingFor(headClient)).toEqual([])
    expect(await mine(askerClient)).toBeNull()
    // A card still open can't answer it: a decline finds nothing, and a save
    // that adds what it asked for marks nothing.
    const [stale] = await requestRows(asker.id)
    expect((await headClient.rpc("decline_access_request", { request_id: stale.id })).error?.message).toBe("not_found")
    expect((await save(headClient, asker.roleId, ["reports.view"])).data).toMatchObject({ answered: [] })
    expect((await requestRows(asker.id))[0]).toMatchObject({ id: stale.id, state: "waiting" })
    expect((await ask(askerClient, ["leads.export"])).error).toBeNull()
    const rows = await requestRows(asker.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ state: "waiting", needs: ["leads.export"], routed_to_role_id: null })
  })
})

describe("answering", () => {
  test("a decline records who and when; asking again starts a new request", async () => {
    const { head, asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    await ask(askerClient, ["reports.view"])
    const [row] = await requestRows(asker.id)

    // Only someone it was sent to answers it.
    expect((await askerClient.rpc("decline_access_request", { request_id: row.id })).error?.message).toBe("not_found")
    expect((await (await signedIn(SUPER_ADMIN)).rpc("decline_access_request", { request_id: row.id })).error?.message).toBe("not_found")
    expect((await (await signedIn(MANAGER)).rpc("decline_access_request", { request_id: row.id })).error?.message).toBe("not_found")

    const declined = await headClient.rpc("decline_access_request", { request_id: row.id })
    expect(declined.error).toBeNull()
    expect(declined.data).toEqual({ id: row.id, name: asker.name })
    expect((await headClient.rpc("decline_access_request", { request_id: row.id })).error?.message).toBe("already_answered")
    expect((await requestRows(asker.id))[0]).toMatchObject({ state: "declined", decided_by: head.id })
    expect(await mine(askerClient)).toMatchObject({ state: "declined", decided_by_name: head.name, sent_to: [] })
    expect((await mine(askerClient))!.decided_at).not.toBeNull()
    expect(await waitingFor(headClient)).toEqual([])

    await ask(askerClient, ["reports.view"])
    expect((await requestRows(asker.id)).map((q) => q.state)).toEqual(["declined", "waiting"])
  })

  test("a save that adds something asked for marks the request added and names the asker", async () => {
    const { head, asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view", "leads.export"])
    await ask(askerClient, ["reports.view", "leads.export"])

    const saved = await save(headClient, asker.roleId, ["reports.view"])
    expect(saved.error).toBeNull()
    expect(saved.data).toMatchObject({ id: asker.roleId, answered: [asker.name] })
    expect((await requestRows(asker.id))[0]).toMatchObject({ state: "added", decided_by: head.id })
    expect(await mine(askerClient)).toMatchObject({ state: "added", decided_by_name: head.name })
    expect(await waitingFor(headClient)).toEqual([])
    expect(await getBellCounts(headClient)).toMatchObject({ ok: true, data: { accessRequests: 0 } })

    // A save that adds nothing asked for answers nobody.
    await ask(askerClient, ["leads.export"])
    expect((await save(headClient, asker.roleId, [], ["reports.view"])).data).toMatchObject({ answered: [] })
    expect((await requestRows(asker.id)).map((q) => q.state)).toEqual(["added", "waiting"])
  })

  test("a request whose asker has left the staff can't be declined", async () => {
    const { asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    await ask(askerClient, ["reports.view"])
    const [row] = await requestRows(asker.id)
    await asSystem((sql) => sql.query("update public.staff_members set active = false where id = $1", [asker.id]))
    expect(await waitingFor(headClient)).toEqual([])
    expect((await headClient.rpc("decline_access_request", { request_id: row.id })).error?.message).toBe("not_found")
    expect((await requestRows(asker.id))[0].state).toBe("waiting")
  })

  test("a request the role already answers in full waits for nobody", async () => {
    // A save that lands between the ask's read of the role and its write
    // leaves it waiting; the list and the bell leave it out.
    const { asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    await ask(askerClient, ["reports.view"])
    await asSystem((sql) =>
      sql.query("update public.roles set permissions = array_append(permissions, 'reports.view') where id = $1", [asker.roleId]),
    )
    expect((await requestRows(asker.id))[0].state).toBe("waiting")
    expect(await waitingFor(headClient)).toEqual([])
    expect(await getBellCounts(headClient)).toMatchObject({ ok: true, data: { accessRequests: 0 } })
  })

  test("every change to a request is audited, naming who made it", async () => {
    const { head, asker, headClient, askerClient } = await headAndAsker(["leads.view", "reports.view"])
    await ask(askerClient, ["reports.view"])
    const [row] = await requestRows(asker.id)
    await headClient.rpc("decline_access_request", { request_id: row.id })
    const audit = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ action: string; actor_staff_id: string; scope: string }>(
        "select action, actor_staff_id, scope from public.audit_log where table_name = 'access_requests' and row_id = $1 order by id",
        [row.id],
      )
      return rows
    })
    expect(audit).toEqual([
      { action: "insert", actor_staff_id: asker.id, scope: "staff_admin" },
      { action: "update", actor_staff_id: head.id, scope: "staff_admin" },
    ])
  })
})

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
  test("changes it with permissions their own role holds", async () => {
    const { asker, headClient } = await headAndAsker(["leads.view", "reports.view", "school.primary"], ["leads.view", "school.primary"])
    expect((await save(headClient, asker.roleId, ["reports.view"])).error).toBeNull()
    expect(await permissionsOf(asker.roleId)).toEqual(["leads.view", "reports.view", "school.primary"])
    expect((await save(headClient, asker.roleId, [], ["reports.view"])).error).toBeNull()
    // One box at a time goes the same way.
    expect((await headClient.rpc("set_role_permission", { role_id: asker.roleId, permission: "reports.view", granted: true })).error).toBeNull()
    expect(await permissionsOf(asker.roleId)).toEqual(["leads.view", "reports.view", "school.primary"])
  })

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
