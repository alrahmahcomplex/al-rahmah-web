import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test } from "vitest"

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ADMISSIONS, SUPER_ADMIN } from "../support/fixtures"

// School split, part 1 (#615, ADR 0011): the two school permissions, the
// helpers that answer which classes a staff member may see, and the shape
// of the managed sets. Nothing reads the helpers yet, so no screen changes.

const PRIMARY = ["DAY CARE", "KG 1", "KG 2", "STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7"]
const SECONDARY = ["FORM 1", "FORM 2", "FORM 3", "FORM 4"]
const SCHOOLS = ["school.primary", "school.secondary"]

const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`

async function insertRole(sql: Client, permissions: string[], retired = false): Promise<{ id: string; permissions: string[] }> {
  const { rows } = await sql.query<{ id: string; permissions: string[] }>(
    "insert into public.roles (name, permissions, retired) values ($1, $2, $3) returning id, permissions",
    [unique("School split"), permissions, retired],
  )
  return rows[0]
}

async function manage(sql: Client, manager: string, managed: string, active = true) {
  await sql.query(
    `insert into public.role_managed_roles (role_id, managed_role_id, active) values ($1, $2, $3)
     on conflict (role_id, managed_role_id) do update set active = excluded.active`,
    [manager, managed, active],
  )
}

async function refusal(sql: Client, work: () => Promise<unknown>): Promise<{ message: string; detail: unknown }> {
  await sql.query("savepoint attempt")
  try {
    await work()
  } catch (error) {
    await sql.query("rollback to savepoint attempt")
    const { message, detail } = error as { message: string; detail?: string }
    return { message, detail: detail ? JSON.parse(detail) : null }
  }
  throw new Error("expected a refusal")
}

async function classesOf(staffId: string): Promise<{ classes: string[]; all: boolean }> {
  return inRolledBackTransaction(async (sql) => {
    await actAsStaff(sql, staffId)
    const { rows } = await sql.query<{ classes: string[]; all: boolean }>(
      "select public.staff_classes()::text[] as classes, public.staff_sees_all() as all",
    )
    return { classes: rows[0].classes, all: rows[0].all }
  })
}

describe("the school permissions", () => {
  test("are on the list with the owner's labels", async () => {
    const { rows } = await inRolledBackTransaction((sql) =>
      sql.query("select name, label from public.permissions where name like 'school.%' order by position"),
    )
    expect(rows).toEqual([
      { name: "school.primary", label: "Access primary school data" },
      { name: "school.secondary", label: "Access secondary school data" },
    ])
  })

  test("every role that views applicants or payments holds a school (day one)", async () => {
    const { rows } = await inRolledBackTransaction((sql) =>
      sql.query(
        `select name from public.roles
         where id <> '5a000000-0000-4000-8000-000000000001'
           and permissions && array['leads.view', 'payments.view']
           and not (permissions && array['school.primary', 'school.secondary'])`,
      ),
    )
    expect(rows).toEqual([])
  })

  test("until part 7, viewing applicants or payments without a school brings both", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      expect((await insertRole(sql, ["leads.view"])).permissions).toEqual(["leads.view", ...SCHOOLS])
      expect((await insertRole(sql, ["payments.view"])).permissions).toEqual(["payments.view", ...SCHOOLS])
      // visits.record brings payments.view, which brings the schools.
      expect((await insertRole(sql, ["visits.record"])).permissions).toEqual(["payments.view", ...SCHOOLS, "visits.record"])
      // A role that already holds one school keeps just that one.
      expect((await insertRole(sql, ["leads.view", "school.primary"])).permissions).toEqual(["leads.view", "school.primary"])
      // A role that views neither gets no school.
      expect((await insertRole(sql, ["agents.approve"])).permissions).toEqual(["agents.approve"])

      const later = await insertRole(sql, ["agents.approve"])
      const { rows } = await sql.query<{ permissions: string[] }>(
        "update public.roles set permissions = permissions || '{leads.view}' where id = $1 returning permissions",
        [later.id],
      )
      expect(rows[0].permissions).toEqual(["agents.approve", "leads.view", ...SCHOOLS])
    })
  })
})

describe("school_of_class", () => {
  test("puts DAY CARE to STD 7 in the primary school and FORM 1 to FORM 4 in the secondary", async () => {
    const { rows } = await inRolledBackTransaction((sql) =>
      sql.query<{ class_name: string; school: string }>(
        "select c::text as class_name, public.school_of_class(c) as school from unnest(enum_range(null::public.lead_class)) as c",
      ),
    )
    expect(Object.fromEntries(rows.map((r) => [r.class_name, r.school]))).toEqual({
      ...Object.fromEntries(PRIMARY.map((c) => [c, "primary"])),
      ...Object.fromEntries(SECONDARY.map((c) => [c, "secondary"])),
    })
  })
})

describe("staff_classes", () => {
  test("gives a primary-only role the primary classes", async () => {
    const staff = await createThrowawayStaff(["leads.view", "school.primary"])
    expect(await classesOf(staff.id)).toEqual({ classes: PRIMARY, all: false })
  })

  test("gives a secondary-only role the secondary classes", async () => {
    const staff = await createThrowawayStaff(["payments.view", "school.secondary"])
    expect(await classesOf(staff.id)).toEqual({ classes: SECONDARY, all: false })
  })

  test("gives a role holding both schools, and the Super Admin, every class", async () => {
    expect(await classesOf(ADMISSIONS.id)).toEqual({ classes: [...PRIMARY, ...SECONDARY], all: true })
    expect(await classesOf(SUPER_ADMIN.id)).toEqual({ classes: [...PRIMARY, ...SECONDARY], all: true })
  })

  test("gives a role with no school no class", async () => {
    const staff = await createThrowawayStaff(["agents.approve"])
    expect(await classesOf(staff.id)).toEqual({ classes: [], all: false })
  })

  test("gives a deactivated staff member no class", async () => {
    const staff = await createThrowawayStaff(["leads.view", "school.primary"])
    const result = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.staff_members set active = false where id = $1", [staff.id])
      await actAsStaff(sql, staff.id)
      const { rows } = await sql.query<{ classes: string[]; all: boolean }>(
        "select public.staff_classes()::text[] as classes, public.staff_sees_all() as all",
      )
      return rows[0]
    })
    expect(result).toEqual({ classes: [], all: false })
  })
})

describe("the managed sets", () => {
  test("a role has at most one managing role", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const [a, b, c] = [await insertRole(sql, []), await insertRole(sql, []), await insertRole(sql, [])]
      await manage(sql, a.id, c.id)

      const refused = await refusal(sql, () => manage(sql, b.id, c.id))
      expect(refused.message).toBe("already_managed")
      const names = await sql.query<{ name: string }>("select name from public.roles where id = any ($1) order by array_position($1, id)", [
        [c.id, a.id],
      ])
      expect(refused.detail).toEqual({ role: names.rows[0].name, manager: names.rows[1].name })

      // Saving the same pair again is fine; once A lets go, B may take it.
      await manage(sql, a.id, c.id)
      await manage(sql, a.id, c.id, false)
      await manage(sql, b.id, c.id)
      // A switched-off pair may stay switched off beside the new manager.
      await manage(sql, a.id, c.id, false)
    })
  })

  test("one statement writing several rows is checked row by row", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const [a, b, c] = [await insertRole(sql, []), await insertRole(sql, []), await insertRole(sql, [])]
      const both = (rows: [string, string][]) =>
        sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2), ($3, $4)", rows.flat())
      expect((await refusal(sql, () => both([[a.id, c.id], [b.id, c.id]]))).message).toBe("already_managed")
      expect((await refusal(sql, () => both([[a.id, b.id], [b.id, a.id]]))).message).toBe("management_cycle")
    })
  })

  test("management has no cycles, however long", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const [a, b, c] = [await insertRole(sql, []), await insertRole(sql, []), await insertRole(sql, [])]
      await manage(sql, a.id, b.id)
      await manage(sql, b.id, c.id)

      const cycle = await refusal(sql, () => manage(sql, b.id, a.id))
      expect(cycle.message).toBe("management_cycle")
      const names = await sql.query<{ name: string }>("select name from public.roles where id = any ($1) order by array_position($1, id)", [
        [a.id, b.id],
      ])
      expect(cycle.detail).toEqual({ role: names.rows[0].name, manager: names.rows[1].name })
      expect((await refusal(sql, () => manage(sql, c.id, a.id))).message).toBe("management_cycle")

      // A switched-off link no longer counts.
      await manage(sql, b.id, c.id, false)
      await manage(sql, c.id, a.id)
    })
  })
})
