import { describe, expect, test } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { MANAGER, SUPER_ADMIN } from "../support/fixtures"

// The guardrailed write functions behind the Staff and roles screen, called
// the way the screen calls them: as a signed-in staff member with the
// publishable key. Each test makes its own staff members so parallel tests
// never change the same person. The Super Admin manages every role's staff
// (#241), so they make these changes; tests/integration/roles-v2.test.ts
// covers the same writes scoped by a managed set.

async function administrator(): Promise<{ person: typeof SUPER_ADMIN; client: SupabaseClient }> {
  return { person: SUPER_ADMIN, client: await signedIn(SUPER_ADMIN) }
}

async function roleId(name: string): Promise<string> {
  const { rows } = await inRolledBackTransaction((sql) =>
    sql.query<{ id: string }>("select id from public.roles where name = $1", [name]),
  )
  return rows[0].id
}

async function staffRow(id: string) {
  const { rows } = await inRolledBackTransaction((sql) =>
    sql.query<{ full_name: string; role_id: string; active: boolean }>(
      "select full_name, role_id, active from public.staff_members where id = $1",
      [id],
    ),
  )
  return rows[0]
}

// A refusal comes back as its code, with the names the message needs.
function expectRefusal(
  result: { error: { message: string; details: string | null } | null },
  code: string,
  details?: Record<string, string>,
) {
  expect(result.error?.message).toBe(code)
  if (details) expect(JSON.parse(result.error?.details ?? "{}")).toEqual(details)
}

describe("assign_staff_role", () => {
  test("own_role: nobody changes their own role", async () => {
    const { person, client } = await administrator()

    expectRefusal(
      await client.rpc("assign_staff_role", { staff_id: person.id, role_id: await roleId("Accountant") }),
      "own_role",
    )
    expect((await staffRow(person.id)).role_id).toBe(person.roleId)
  })

  test("role_retired: nobody is given a retired role", async () => {
    const { client } = await administrator()
    const target = await createThrowawayStaff(["leads.view"])

    expectRefusal(
      await client.rpc("assign_staff_role", { staff_id: target.id, role_id: await roleId("Receptionist") }),
      "role_retired",
      { role: "Receptionist" },
    )
    expect((await staffRow(target.id)).role_id).toBe(target.roleId)
  })
})

describe("deactivate_staff_member", () => {
  test("own_account: nobody deactivates themselves", async () => {
    const { person, client } = await administrator()

    expectRefusal(await client.rpc("deactivate_staff_member", { staff_id: person.id }), "own_account")
    expect((await staffRow(person.id)).active).toBe(true)
  })
})

describe("reactivate_staff_member", () => {
  test("retired_role_on_reactivate: someone on a retired role is given a current role first, then reactivated", async () => {
    const { client } = await administrator()
    const target = await createThrowawayStaff(["leads.view"])
    await asSystem(async (sql) => {
      await sql.query("update public.staff_members set active = false where id = $1", [target.id])
      await sql.query("update public.roles set retired = true where id = $1", [target.roleId])
    })

    expectRefusal(
      await client.rpc("reactivate_staff_member", { staff_id: target.id }),
      "retired_role_on_reactivate",
      { name: target.name, role: target.roleName },
    )
    expect((await staffRow(target.id)).active).toBe(false)

    const admissions = await roleId("Admissions Staff")
    expect((await client.rpc("assign_staff_role", { staff_id: target.id, role_id: admissions })).error).toBeNull()
    expect((await client.rpc("reactivate_staff_member", { staff_id: target.id })).error).toBeNull()
    expect(await staffRow(target.id)).toMatchObject({ role_id: admissions, active: true })
  })
})

describe("correct_staff_name", () => {
  test("a Manager's own name is corrected by whoever manages their role, not by themselves", async () => {
    const client = await signedIn(MANAGER)

    expectRefusal(await client.rpc("correct_staff_name", { staff_id: MANAGER.id, full_name: "Fixed Name" }), "forbidden")
    expect((await staffRow(MANAGER.id)).full_name).toBe(MANAGER.name)
  })
})
