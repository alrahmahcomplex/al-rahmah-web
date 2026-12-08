import { describe, expect, test } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"

import { createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { SUPER_ADMIN } from "../support/fixtures"

// The guardrailed role functions behind the Staff and roles screen, called
// the way the screen calls them: as the signed-in Super Admin, the only one
// who changes roles (#241), with the publishable key. Each test makes its
// own roles, so parallel tests never change the same one.

async function administrator(): Promise<{ person: typeof SUPER_ADMIN; client: SupabaseClient }> {
  return { person: SUPER_ADMIN, client: await signedIn(SUPER_ADMIN) }
}

async function roleRow(id: string) {
  const { rows } = await inRolledBackTransaction((sql) =>
    sql.query<{ name: string; permissions: string[]; retired: boolean }>(
      "select name, permissions, retired from public.roles where id = $1",
      [id],
    ),
  )
  return rows[0]
}

// A refusal comes back as its code, with the names the message needs.
function expectRefusal(
  result: { error: { message: string; details: string | null } | null },
  code: string,
  details?: Record<string, unknown>,
) {
  expect(result.error?.message).toBe(code)
  if (details) expect(JSON.parse(result.error?.details ?? "{}")).toEqual(details)
}

describe("retire_role", () => {
  test("role_has_active_holders: retirement is refused while active staff hold the role, naming them", async () => {
    const { client } = await administrator()
    const first = await createThrowawayStaff(["leads.view"])
    const second = await createThrowawayStaff(["leads.view"])
    await client.rpc("assign_staff_role", { staff_id: second.id, role_id: first.roleId })

    expectRefusal(await client.rpc("retire_role", { role_id: first.roleId }), "role_has_active_holders", {
      role: first.roleName,
      names: [first.name, second.name].sort(),
    })
    expect((await roleRow(first.roleId)).retired).toBe(false)
  })

  test("deactivated holders don't block retirement", async () => {
    const { client } = await administrator()
    const holder = await createThrowawayStaff(["leads.view"])
    await client.rpc("deactivate_staff_member", { staff_id: holder.id })

    expect((await client.rpc("retire_role", { role_id: holder.roleId })).error).toBeNull()
    expect((await roleRow(holder.roleId)).retired).toBe(true)
  })
})
