import { readFileSync } from "node:fs"
import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test } from "vitest"

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { SUPER_ADMIN } from "../support/fixtures"

// School split, part 7 (#622, ADR 0011): the split is on. Every role holds
// View applicants, a role's schools are only what its boxes say, and the
// migration changes no production role's access on day one.

const MIGRATION = "supabase/migrations/20270307100100_school_split_on.sql"
const SCHOOLS = ["school.primary", "school.secondary"]

async function insertRole(sql: Client, permissions: string[], retired = false): Promise<{ id: string; permissions: string[] }> {
  const { rows } = await sql.query<{ id: string; permissions: string[] }>(
    "insert into public.roles (name, permissions, retired) values ($1, $2, $3) returning id, permissions",
    [`School split on ${randomUUID().slice(0, 8)}`, permissions, retired],
  )
  return rows[0]
}

// Every role's permissions, and the classes its schools give it: the
// expression staff_classes() applies to the caller's role.
async function everyRole(sql: Client): Promise<Map<string, { permissions: string[]; classes: string[] }>> {
  const { rows } = await sql.query<{ id: string; permissions: string[]; classes: string[] }>(
    `select r.id, r.permissions,
            array(select c::text from unnest(enum_range(null::public.lead_class)) as c
                  where ('school.' || public.school_of_class(c)) = any (r.permissions) order by c) as classes
     from public.roles r`,
  )
  return new Map(rows.map((row) => [row.id, { permissions: row.permissions, classes: row.classes }]))
}

describe("day one", () => {
  test("the migration's update changes no role that holds View applicants, live or retired", async () => {
    const dayOne = readFileSync(MIGRATION, "utf8").match(/^update public\.roles\nset permissions = permissions \|\| array\['leads\.view'\][^;]*;/m)?.[0]
    if (!dayOne) throw new Error(`the day-one update is not in ${MIGRATION}`)

    await inRolledBackTransaction(async (sql) => {
      // One snapshot, so roles other tests write meanwhile don't show as changed.
      await sql.query("set transaction isolation level repeatable read")
      await sql.query("select public.set_audit_actor('system')")
      // Roles as production holds them today: View applicants and both
      // schools (part 1), written without this migration's trigger.
      await sql.query("set local session_replication_role = replica")
      const desk = await insertRole(sql, ["follow_ups.record", "leads.view", "payments.view", "visits.record", ...SCHOOLS])
      const retired = await insertRole(sql, ["leads.view", "reports.view", ...SCHOOLS], true)
      // Two shapes production doesn't have, recorded: a role without View
      // applicants gains it, as the owner decided (answer A on #614).
      const payments = await insertRole(sql, ["payments.view", ...SCHOOLS])
      const agents = await insertRole(sql, ["agents.approve"])
      await sql.query("set local session_replication_role = origin")

      const before = await everyRole(sql)
      await sql.query(dayOne)
      const after = await everyRole(sql)

      const changed = [...after].filter(([id, role]) => JSON.stringify(role) !== JSON.stringify(before.get(id))).map(([id]) => id)
      expect(changed.sort()).toEqual([payments.id, agents.id].sort())
      expect(after.get(desk.id)).toEqual(before.get(desk.id))
      expect(after.get(retired.id)).toEqual(before.get(retired.id))
      expect(after.get(payments.id)).toEqual({ permissions: ["leads.view", "payments.view", ...SCHOOLS], classes: before.get(payments.id)!.classes })
      // With no school it sees no student.
      expect(after.get(agents.id)).toEqual({ permissions: ["agents.approve", "leads.view"], classes: [] })
      expect(after.get(SUPER_ADMIN.roleId)?.permissions).toEqual([])
    })
  })
})

describe("View applicants on every role", () => {
  test("is added to a new role, and kept on a save that leaves it off, with what needs it", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      expect((await insertRole(sql, ["agents.approve"])).permissions).toEqual(["agents.approve", "leads.view"])
      const reports = await insertRole(sql, ["reports.view"])
      expect(reports.permissions).toEqual(["leads.view", "reports.view"])
      const { rows } = await sql.query<{ permissions: string[] }>(
        "update public.roles set permissions = array['reports.view'] where id = $1 returning permissions",
        [reports.id],
      )
      expect(rows[0].permissions).toEqual(["leads.view", "reports.view"])
    })
  })

  test("stays when the Super Admin saves the role without it", async () => {
    const person = await createThrowawayStaff(["follow_ups.record"])
    const saved = await (await signedIn(SUPER_ADMIN)).rpc("save_role_changes", {
      role_id: person.roleId,
      add_permissions: [],
      remove_permissions: ["leads.view"],
      add_managed_role_ids: [],
      remove_managed_role_ids: [],
    })
    expect(saved.error).toBeNull()
    const { rows } = await inRolledBackTransaction((sql) =>
      sql.query<{ permissions: string[] }>("select permissions from public.roles where id = $1", [person.roleId]),
    )
    expect(rows[0].permissions).toEqual(["follow_ups.record", "leads.view"])
  })
})

describe("a role's schools", () => {
  test("are only what its boxes say: applicants or payments bring none", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      expect((await insertRole(sql, ["leads.view"])).permissions).toEqual(["leads.view"])
      expect((await insertRole(sql, ["visits.record"])).permissions).toEqual(["leads.view", "payments.view", "visits.record"])
      expect((await insertRole(sql, ["school.secondary"])).permissions).toEqual(["leads.view", "school.secondary"])
    })
  })

  test("a role with no school sees no class and no student", async () => {
    const person = await createThrowawayStaff(["follow_ups.record"])
    const seen = await inRolledBackTransaction(async (sql) => {
      await actAsStaff(sql, person.id)
      const { rows } = await sql.query<{ classes: string[]; leads: number }>(
        "select public.staff_classes()::text[] as classes, (select count(*) from public.leads)::int as leads",
      )
      return rows[0]
    })
    expect(seen).toEqual({ classes: [], leads: 0 })
  })
})
