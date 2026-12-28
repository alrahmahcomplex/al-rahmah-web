import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test } from "vitest"

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, SUPER_ADMIN, type FixtureStaff } from "../support/fixtures"

// Who reads what on the Audit page (20270318100100_audit_for_managers.sql):
// anyone whose role manages another reads their own actions and those of the
// roles their role manages or managed, within what their role may see.
// Everything a test writes is rolled back; only the readers' accounts stay.

type Person = FixtureStaff & { roleId: string }

// Manages others and sees both schools and the payments.
let head: Person
// Manages others and sees the primary school alone, no payments.
let primaryHead: Person

beforeAll(async () => {
  head = await createThrowawayStaff(["leads.view", "payments.view"])
  primaryHead = await createThrowawayStaff(["leads.view", "school.primary"])
})

const asSystem = async (sql: Client) => {
  await sql.query("select public.set_audit_actor('system')")
}

async function role(sql: Client, permissions: string[] = ["leads.view"]): Promise<string> {
  const { rows } = await sql.query("insert into public.roles (name, permissions) values ($1, $2) returning id", [`Audit ${randomUUID().slice(0, 8)}`, permissions])
  return rows[0].id
}

async function member(sql: Client, roleId: string): Promise<string> {
  const suffix = randomUUID().slice(0, 8)
  const { rows } = await sql.query("insert into public.staff_members (full_name, email, role_id) values ($1, $2, $3) returning id", [
    `AUDIT ${suffix}`,
    `audit-${suffix}@example.test`,
    roleId,
  ])
  return rows[0].id
}

async function manage(sql: Client, manager: string, managed: string, active = true) {
  await sql.query(
    `insert into public.role_managed_roles (role_id, managed_role_id, active) values ($1, $2, $3)
     on conflict (role_id, managed_role_id) do update set active = excluded.active`,
    [manager, managed, active],
  )
}

type Line = { table?: string | null; row?: string; lead?: string | null; scope?: string; action?: string; values?: Record<string, unknown>; kind?: string }

// One audit row, as a trigger or an action would leave it now.
async function did(sql: Client, actor: string | null, { table = "promo_codes", row, lead = null, scope = "staff_admin", action = "update", values = { name: "x" }, kind }: Line = {}): Promise<number> {
  const { rows } = await sql.query(
    `insert into public.audit_log (table_name, row_id, lead_id, action, new_values, scope, actor_kind, actor_staff_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [table, row ?? randomUUID(), lead, action, JSON.stringify(values), scope, kind ?? "staff", actor],
  )
  return Number(rows[0].id)
}

async function as<T>(sql: Client, staffId: string, work: () => Promise<T>): Promise<T> {
  await actAsStaff(sql, staffId)
  const answer = await work()
  await sql.query("reset role")
  await sql.query("select set_config('request.jwt.claims', '', true)")
  return answer
}

type Entry = { id: string; new_values: Record<string, unknown> | null; actor_name: string }

async function read(sql: Client, staffId: string, id: number): Promise<Entry | null> {
  return as(sql, staffId, async () => (await sql.query<Entry>("select id, new_values, actor_name from public.audit_entries(entry_id => $1)", [id])).rows[0] ?? null)
}

/** Which of the named rows the person reads. */
async function reads(sql: Client, staffId: string, lines: Record<string, number>): Promise<string[]> {
  const out: string[] = []
  for (const [name, id] of Object.entries(lines)) if (await read(sql, staffId, id)) out.push(name)
  return out
}

async function student(sql: Client, school: "primary" | "secondary"): Promise<{ id: string; contact: string; className: string }> {
  // A student whose parent has no child in the other school.
  const { rows } = await sql.query(
    `select l.id, l.guardian_contact_id as contact, l.class_name as "className" from public.leads l
     where l.guardian_contact_id is not null and public.school_of_class(l.class_name) = $1
       and not exists (select 1 from public.leads o where o.guardian_contact_id = l.guardian_contact_id and public.school_of_class(o.class_name) <> $1)
     order by l.created_at, l.id limit 1`,
    [school],
  )
  return rows[0]
}

describe("who opens the audit", () => {
  test("someone who manages no one is refused by every reader, their own actions included", async () => {
    const client = await signedIn(ACCOUNTANT)
    for (const [fn, args] of [
      ["audit_entries", {}],
      ["audit_staff", {}],
      ["audit_related", { contact_ids: [], batch_ids: [], record_ids: [] }],
    ] as const) {
      expect((await client.rpc(fn, args)).error?.message, fn).toBe("forbidden")
    }
  })

  test("a role that stopped managing its last role is refused, and a manager never reads audit_log itself", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const managed = await role(sql)
      await manage(sql, head.roleId, managed)
      await did(sql, await member(sql, managed))
      expect(await as(sql, head.id, async () => (await sql.query("select count(*)::int as n from public.audit_log")).rows[0].n)).toBe(0)
      await manage(sql, head.roleId, managed, false)
      await expect(as(sql, head.id, () => sql.query("select * from public.audit_entries()"))).rejects.toThrow("forbidden")
    })
  })
})

describe("whose actions a manager reads", () => {
  test("their own and their managed staff's, and no one else's", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const [managed, below, other] = [await role(sql), await role(sql), await role(sql)]
      await manage(sql, head.roleId, managed)
      // Direct management only: a managed role's own managed role is not the reader's.
      await manage(sql, managed, below)
      const lines = {
        own: await did(sql, head.id),
        managed: await did(sql, await member(sql, managed)),
        peer: await did(sql, await member(sql, head.roleId)),
        below: await did(sql, await member(sql, below)),
        other: await did(sql, await member(sql, other)),
        superAdmin: await did(sql, SUPER_ADMIN.id),
        system: await did(sql, null, { kind: "system" }),
        form: await did(sql, null, { kind: "public_form" }),
        workbook: await did(sql, null, { kind: "workbook_import" }),
      }
      expect(await reads(sql, head.id, lines)).toEqual(["own", "managed"])
      expect(await reads(sql, SUPER_ADMIN.id, lines)).toEqual(Object.keys(lines))
    })
  })

  test("only for the time the role was managed", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const [staying, past] = [await role(sql), await role(sql)]
      await manage(sql, head.roleId, staying)
      const person = await member(sql, past)
      const before = await did(sql, person)
      await manage(sql, head.roleId, past)
      const during = await did(sql, person)
      await manage(sql, head.roleId, past, false)
      const after = await did(sql, person)
      await manage(sql, head.roleId, past)
      const again = await did(sql, person)
      expect(await reads(sql, head.id, { before, during, after, again })).toEqual(["during", "again"])
    })
  })

  test("only for the time the person was in the role, and their own move out of it", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const [managed, other] = [await role(sql), await role(sql)]
      await manage(sql, head.roleId, managed)
      const person = await member(sql, other)
      const move = (to: string) => sql.query("update public.staff_members set role_id = $2 where id = $1", [person, to])
      const before = await did(sql, person)
      await move(managed)
      const during = await did(sql, person)
      await move(other)
      const after = await did(sql, person)
      expect(await reads(sql, head.id, { before, during, after })).toEqual(["during"])
      const staff = await as(sql, head.id, async () => (await sql.query("select id, role_id from public.audit_staff()")).rows)
      // Named still, but their role now is no longer the reader's to know.
      expect(staff).toContainEqual({ id: person, role_id: null })
      expect(staff).toContainEqual({ id: head.id, role_id: head.roleId })
      expect(staff).toHaveLength(2)
    })
  })

  test("a new holder reads what the role's staff did before them; someone who left reads none of it", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const [managingRole, managed, elsewhere] = [await role(sql, ["leads.view", "school.primary", "school.secondary"]), await role(sql), await role(sql)]
      await manage(sql, managingRole, managed)
      const old = await did(sql, await member(sql, managed))
      // The reader takes the managing role after the action.
      await sql.query("update public.staff_members set role_id = $2 where id = $1", [head.id, managingRole])
      expect(await reads(sql, head.id, { old })).toEqual(["old"])
      // Moved to a role that manages someone else, they lose it.
      const next = await role(sql)
      await manage(sql, next, elsewhere)
      await sql.query("update public.staff_members set role_id = $2 where id = $1", [head.id, next])
      expect(await reads(sql, head.id, { old })).toEqual([])
    })
  })
})

describe("what a manager's rows may be about", () => {
  test("a student row needs the student's school, and a payment row payments.view", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const managed = await role(sql)
      const primary = await student(sql, "primary")
      const secondary = await student(sql, "secondary")
      const lines = async (actor: string) => ({
        primary: await did(sql, actor, { table: "interviews", lead: primary.id, scope: "lead" }),
        secondary: await did(sql, actor, { table: "interviews", lead: secondary.id, scope: "lead" }),
        primaryPayment: await did(sql, actor, { table: "school_fee_payments", lead: primary.id, scope: "payment" }),
        secondaryPayment: await did(sql, actor, { table: "school_fee_payments", lead: secondary.id, scope: "payment" }),
        primaryContact: await did(sql, actor, { table: "guardian_contacts", row: primary.contact, scope: "lead" }),
        secondaryContact: await did(sql, actor, { table: "guardian_contacts", row: secondary.contact, scope: "lead" }),
        fees: await did(sql, actor, { table: "fee_schedules", scope: "payment" }),
        agent: await did(sql, actor, { table: "marketing_agents", scope: "lead" }),
        gone: await did(sql, actor, { table: null, action: "record_deleted", scope: "lead", values: { kind: "student", name: "A", class: primary.className } }),
        goneSecondary: await did(sql, actor, { table: null, action: "record_deleted", scope: "lead", values: { kind: "student", name: "B", class: secondary.className } }),
        goneFees: await did(sql, actor, { table: null, action: "record_deleted", scope: "payment", values: { kind: "fee_schedule", name: "2027" } }),
        settings: await did(sql, actor, { table: "sms_settings" }),
        unknown: await did(sql, actor, { table: "a_table_no_rule_names", scope: "lead" }),
        assigned: await did(sql, actor, { table: null, lead: primary.id, action: "applicant_assigned", scope: "lead" }),
        // A student's row needs a rule too.
        unknownOfStudent: await did(sql, actor, { table: "a_table_no_rule_names", lead: primary.id, scope: "lead" }),
        unknownAction: await did(sql, actor, { table: null, lead: primary.id, action: "an_action_no_rule_names", scope: "lead" }),
      })

      await manage(sql, primaryHead.roleId, managed)
      const seen = ["primary", "primaryContact", "agent", "gone", "assigned"]
      // Their own actions follow the same rules.
      expect(await reads(sql, primaryHead.id, await lines(primaryHead.id))).toEqual(seen)
      expect(await reads(sql, primaryHead.id, await lines(await member(sql, managed)))).toEqual(seen)

      await manage(sql, primaryHead.roleId, managed, false)
      await manage(sql, head.roleId, managed)
      const all = await lines(await member(sql, managed))
      expect(await reads(sql, head.id, all)).toEqual(Object.keys(all).filter((name) => name !== "settings" && !name.startsWith("unknown")))
    })
  })

  test("a record search finds nothing about a student of the other school, not even their parent", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const primary = await student(sql, "primary")
      const secondary = await student(sql, "secondary")
      // One parent, a child in each school.
      await sql.query("update public.leads set guardian_contact_id = $2 where id = $1", [secondary.id, primary.contact])
      // One line for each reader, as a role has one managing role.
      const lines: number[] = []
      for (const each of [head, primaryHead]) {
        const managed = await role(sql)
        await manage(sql, each.roleId, managed)
        lines.push(await did(sql, await member(sql, managed), { table: "guardian_contacts", row: primary.contact, scope: "lead" }))
      }
      const { rows } = await sql.query("select id, admission_number as number from public.leads where id = any ($1)", [[primary.id, secondary.id]])
      const numberOf = (id: string) => rows.find((each) => each.id === id).number as string
      const finds = async (staff: string, record: string) =>
        (await as(sql, staff, async () => (await sql.query("select id from public.audit_entries(record => $1)", [record])).rows)).some((each) => lines.includes(Number(each.id)))

      for (const record of [secondary.id, numberOf(secondary.id)]) {
        expect(await as(sql, primaryHead.id, async () => (await sql.query("select id from public.audit_entries(record => $1)", [record])).rows)).toEqual([])
        expect(await finds(head.id, record)).toBe(true)
      }
      for (const record of [primary.id, numberOf(primary.id)]) expect(await finds(primaryHead.id, record)).toBe(true)
    })
  })

  test("a deleted code they may not see answers like a code nobody held", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const managed = await role(sql)
      await manage(sql, head.roleId, managed)
      const gone = (number: string): Line => ({ table: null, action: "record_deleted", scope: "lead", values: { kind: "promo_code", name: "X", number } })
      await did(sql, SUPER_ADMIN.id, gone("ZZHIDDEN1"))
      const seen = await did(sql, await member(sql, managed), gone("ZZSEEN1"))
      const search = (record: string) => as(sql, head.id, async () => (await sql.query("select id from public.audit_entries(record => $1)", [record])).rows.map((each) => Number(each.id)))
      expect(await search("ZZHIDDEN1")).toEqual([])
      expect(await search("ZZNOBODY1")).toEqual([])
      expect(await search("ZZSEEN1")).toEqual([seen])
    })
  })

  test("someone who sees one school reads a row without the other students it lists", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const managed = await role(sql)
      const actor = await member(sql, managed)
      const values = { kind: "retired", lead_ids: [randomUUID()], student_count: 4 }
      const line: Line = { table: "agent_status_changes", scope: "lead", action: "insert", values }
      const exported: Line = { table: "export_log", action: "insert", values: { kind: "students", row_count: 7, filters: { query: "ZAINAB", lead_count: 7, class_name: "FORM 1" } } }
      const imported: Line = { table: "import_batches", action: "insert", values: { kind: "agents", row_count: 4 } }

      const deleted: Line = { table: null, action: "record_deleted", scope: "lead", values: { kind: "promo_code", name: "X", students: 3, rows_deleted: 9 } }

      await manage(sql, primaryHead.roleId, managed)
      expect((await read(sql, primaryHead.id, await did(sql, actor, deleted)))?.new_values).toEqual({ kind: "promo_code", name: "X" })
      expect((await read(sql, primaryHead.id, await did(sql, actor, line)))?.new_values).toEqual({ kind: "retired" })
      expect((await read(sql, primaryHead.id, await did(sql, actor, exported)))?.new_values).toEqual({ kind: "students", filters: { class_name: "FORM 1" } })
      const students: Line = { table: "import_batches", action: "insert", values: { kind: "current_students", row_count: 4, created_count: 3, updated_count: 0, skipped_count: 1 } }
      expect((await read(sql, primaryHead.id, await did(sql, actor, students)))?.new_values).toEqual({ kind: "current_students" })
      // An agents import counts agents, not students.
      expect((await read(sql, primaryHead.id, await did(sql, actor, imported)))?.new_values).toEqual({ kind: "agents", row_count: 4 })
      // A real export by someone who sees both schools.
      await manage(sql, primaryHead.roleId, head.roleId)
      await as(sql, head.id, () =>
        sql.query("select public.record_table_export('interviews', array['student'], 12, 'csv', $1)", [{ enrollment_year: 2027, scope: "full" }]),
      )
      const { rows: logged } = await sql.query("select id from public.audit_log where table_name = 'export_log' and actor_staff_id = $1 order by id desc limit 1", [head.id])
      const real = (await read(sql, primaryHead.id, Number(logged[0].id)))?.new_values
      expect(real).toMatchObject({ kind: "interviews", filters: { scope: "full" } })
      expect(real).not.toHaveProperty("row_count")
      await manage(sql, primaryHead.roleId, head.roleId, false)
      await manage(sql, primaryHead.roleId, managed, false)
      await manage(sql, head.roleId, managed)
      for (const each of [line, exported, deleted, students]) expect((await read(sql, head.id, await did(sql, actor, each)))?.new_values).toEqual(each.values)
    })
  })

  test("a staff or role row shows only when it is about them or someone they manage", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const [managed, other] = [await role(sql), await role(sql)]
      await manage(sql, head.roleId, managed)
      const actor = await member(sql, managed)
      const outsider = await member(sql, other)
      const invite = (staff: string): Line => ({ table: null, action: "invite_sent", values: { staff_member_id: staff } })
      const lines = {
        self: await did(sql, head.id, { table: "staff_members", row: head.id }),
        managed: await did(sql, head.id, { table: "staff_members", row: actor }),
        outsider: await did(sql, head.id, { table: "staff_members", row: outsider }),
        invited: await did(sql, head.id, invite(actor)),
        invitedOutsider: await did(sql, head.id, invite(outsider)),
        ownRole: await did(sql, head.id, { table: "roles", row: head.roleId }),
        managedRole: await did(sql, head.id, { table: "roles", row: managed }),
        otherRole: await did(sql, head.id, { table: "roles", row: other }),
      }
      expect(await reads(sql, head.id, lines)).toEqual(["self", "managed", "invited", "ownRole", "managedRole"])
    })
  })

  test("the names beside the entries keep to the same students", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      const managed = await role(sql)
      await manage(sql, primaryHead.roleId, managed)
      const primary = await student(sql, "primary")
      const secondary = await student(sql, "secondary")
      const matched = { pending_family_match_id: randomUUID() }
      for (const { contact } of [primary, secondary]) await did(sql, null, { kind: "system", table: "guardian_contacts", row: contact, scope: "lead", values: matched })
      const [gone, hidden] = [randomUUID(), randomUUID()]
      await did(sql, SUPER_ADMIN.id, { table: null, row: gone, action: "record_deleted", scope: "lead", values: { kind: "student", name: "GONE", number: "ADMSN-1", class: "STD 1" } })
      await did(sql, SUPER_ADMIN.id, { table: null, row: hidden, action: "record_deleted", scope: "lead", values: { kind: "student", name: "HIDDEN", number: "ADMSN-2", class: "FORM 1" } })

      const related = await as(sql, primaryHead.id, async () =>
        (await sql.query("select public.audit_related($1, '{}', $2) as v", [[primary.contact, secondary.contact], [gone, hidden]])).rows[0].v,
      )
      expect(new Set(related.matches.map((each: { contact: string }) => each.contact))).toEqual(new Set([primary.contact]))
      expect(related.deleted).toEqual([{ id: gone, kind: "student", name: "GONE", number: "ADMSN-1" }])
    })
  })
})

describe("reading in parts", () => {
  test("before_at and before_id go on from the last entry read, with none missed or repeated", async () => {
    await inRolledBackTransaction(async (sql) => {
      await asSystem(sql)
      await manage(sql, head.roleId, await role(sql))
      const ids: number[] = []
      for (let i = 0; i < 5; i++) ids.push(await did(sql, head.id))
      const got = await as(sql, head.id, async () => {
        const seen: number[] = []
        let at: string | null = null
        let id: string | null = null
        for (;;) {
          const { rows }: { rows: { id: string; at: string; total: string }[] } = await sql.query(
            "select id, created_at::text as at, total from public.audit_entries(page_limit => 2, before_at => $1, before_id => $2)",
            [at, id],
          )
          if (rows.length === 0) return seen
          expect(Number(rows[0].total)).toBe(ids.length - seen.length)
          seen.push(...rows.map((row) => Number(row.id)))
          at = rows.at(-1)!.at
          id = rows.at(-1)!.id
        }
      })
      expect(got).toEqual([...ids].reverse())
    })
  })
})

test("every audited table and action has a rule, so a new one is hidden on purpose or not at all", async () => {
  await inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query(
      `select s.table_name::text as name from public.audit_scopes s where s.lead_id_column is null and public.audit_rule_of(s.table_name::text) is null
       union all
       select k.kind from public.audit_action_kinds k where public.audit_rule_of(k.kind) is null
       union all
       select s.table_name::text from public.audit_scopes s where s.lead_id_column is not null
         and coalesce(public.audit_rule_of(s.table_name::text), '') not in ('lead', 'payments')
       union all
       -- Actions some functions write to audit_log themselves, so audit_action_kinds doesn't hold them.
       select w.action from (
         select distinct (regexp_matches(p.prosrc, 'insert into public\\.audit_log[^;]*?''([a-z_]+)'',\\s*jsonb_build_object', 'g'))[1] as action
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
       ) w
       where w.action <> 'record_deleted' and public.audit_rule_of(w.action) is null`,
    )
    // audit_scopes names its tables through regclass, so public ones print bare.
    expect(rows.map((row) => row.name)).toEqual([])
  })
})
