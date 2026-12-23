import { Client } from "pg"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

// The delete registry (#645, spec #644 "Registry and tests", ADR 0012).
// record_delete_tables says, for each kind of record, every table and column
// that holds it and what a delete does there; refuse_delete() lets a delete
// through only on the tables it registers as deleted. These tests read the
// catalog, so a migration that adds a column pointing at a deletable record
// fails here until the registry says what happens to it.
//
// The per-kind full-fixture tests (a row in every registered table, delete,
// nothing left) sit with the delete functions: delete-student.test.ts (#646)
// and the others' (#647).

type Registered = { kind: string; table: string; column: string; how: "deleted" | "cleared" | "dangling" | "blocks" }

const KINDS = ["fee_schedule", "group_link", "marketing_agent", "promo_code", "student"]

// The only functions that may call begin_record_delete and
// finish_record_delete, as #646 and #647 add them.
const DELETE_FUNCTIONS = ["delete_student", "delete_marketing_agent", "delete_promo_code", "delete_fee_schedule", "delete_group_link"]

// The only functions that read or write the allowance's setting.
const ALLOWANCE_FUNCTIONS = ["begin_record_delete", "finish_record_delete", "refuse_audit_log_change", "refuse_delete"]

// Columns that look like a pointer at a deletable record but are not one.
const NOT_A_REFERENCE: Readonly<Record<string, string>> = {
  "discount_requests.request_id": "an idempotency key the screen sends",
  "payment_adjustments.request_id": "an idempotency key the screen sends",
  "school_fee_payments.request_id": "an idempotency key the screen sends",
  "school_fee_refunds.request_id": "an idempotency key the screen sends",
  "seat_calls.request_id": "an idempotency key the screen sends",
  "sibling_fee_edits.request_id": "an idempotency key the screen sends",
  "streams.request_id": "an idempotency key the screen sends",
  "seat_sync_queue.actor_staff_id": "a staff member, who is never deleted",
  "agent_events.error_code": "an error code, not a discount code",
  "sms_sends.error_code": "an error code, not a discount code",
  "fee_schedules.academic_year_start": "a date, not a year another row points at",
}

// Every jsonb column, with the ids it holds and what a delete leaves there.
const JSONB_REVIEWED: Readonly<Record<string, string>> = {
  "admission_submissions.outcomes":
    "lead ids, names and Admission Numbers of the form's children; the submission goes when all its leads go, otherwise the deleted one keeps only its id, result and a deleted flag there",
  "audit_log.new_values":
    "ids of any row (leads, contacts, agents, payments...); a deleted record's own lines go, ids in other lines dangle",
  "audit_log.old_values": "as new_values",
  "export_log.filters": "the filters and lead_count, or a table's year and scope, no ids",
  "re_applications.sent_form": "the form as the parent sent it: names, phone and class, no ids",
  "sibling_fee_edits.changes": "lead ids of the group's members; a deleted student's edits go, its id in a sibling's edit dangles",
  "sms_sends.carried": "lead_id and the numbers an SMS carried; student SMS rows stay for the SMS budget, the lead_id dangles",
}

let sql: Client
let registry: Registered[]

beforeAll(async () => {
  sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  registry = (
    await sql.query<Registered>(
      `select kind, replace(table_name::regclass::text, 'public.', '') as table, column_name as column, how
       from public.record_delete_tables order by 1, 2, 3`,
    )
  ).rows
})

afterAll(async () => {
  await sql?.end()
})

const key = (table: string, column: string) => `${table}.${column}`
const registeredFor = (kind: string) => registry.filter((r) => r.kind === kind)
const deletedTables = (kind: string) => new Set(registeredFor(kind).filter((r) => r.how === "deleted").map((r) => r.table))

describe("the registry", () => {
  test("covers the five kinds, each from its record's own row", async () => {
    expect([...new Set(registry.map((r) => r.kind))].sort()).toEqual(KINDS)
    const { rows } = await sql.query<{ kind: string; root: string }>(
      "select k as kind, replace(public.record_delete_root(k)::text, 'public.', '') as root from unnest($1::text[]) as k",
      [KINDS],
    )
    for (const { kind, root } of rows) {
      expect(registry, kind).toContainEqual({ kind, table: root, column: "id", how: "deleted" })
    }
  })

  test("names only columns that exist", async () => {
    const { rows } = await sql.query<{ table: string; column: string }>(
      `select replace(r.table_name::regclass::text, 'public.', '') as table, r.column_name as column
       from public.record_delete_tables r
       where not exists (
           select 1 from pg_attribute a
           where a.attrelid = r.table_name and a.attname = r.column_name and a.attnum > 0 and not a.attisdropped
       )`,
    )
    expect(rows).toEqual([])
  })

  test("registers every foreign key into a table a kind deletes from", async () => {
    const { rows: keys } = await sql.query<{ child: string; column: string; parent: string }>(
      `select replace(c.conrelid::regclass::text, 'public.', '') as child, a.attname as column,
              replace(c.confrelid::regclass::text, 'public.', '') as parent
       from pg_constraint c
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
       where c.contype = 'f' and c.connamespace = 'public'::regnamespace
       order by 1, 2`,
    )
    const missing: string[] = []
    for (const kind of KINDS) {
      const deleted = deletedTables(kind)
      for (const fk of keys) {
        if (!deleted.has(fk.parent)) continue
        if (!registeredFor(kind).some((r) => r.table === fk.child && r.column === fk.column)) {
          missing.push(`${kind}: ${key(fk.child, fk.column)} -> ${fk.parent}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  test("registers every other id, year and code column, or says why it points at nothing deletable", async () => {
    const { rows } = await sql.query<{ table: string; column: string }>(
      `select c.relname as table, a.attname as column
       from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and (
             (a.attname ~ '(_id|_ids)$' and format_type(a.atttypid, a.atttypmod) in ('uuid', 'uuid[]')
              and not exists (
                  select 1 from pg_constraint k
                  where k.conrelid = c.oid and k.contype in ('f', 'p') and a.attnum = any (k.conkey)
              ))
             or a.attname ~ 'year'
             or (a.attname ~ 'code' and format_type(a.atttypid, a.atttypmod) in ('text', 'text[]'))
         )
       order by 1, 2`,
    )
    const columns = rows.map((row) => key(row.table, row.column))
    const unexplained = columns.filter((column) => !(column in NOT_A_REFERENCE) && !registry.some((r) => key(r.table, r.column) === column))
    expect(unexplained).toEqual([])
    // Every reason given still names a column that exists and isn't registered.
    expect(Object.keys(NOT_A_REFERENCE).filter((column) => !columns.includes(column))).toEqual([])
    expect(Object.keys(NOT_A_REFERENCE).filter((column) => registry.some((r) => key(r.table, r.column) === column))).toEqual([])
  })

  test("every jsonb column is on the reviewed list, saying which ids it holds", async () => {
    const { rows } = await sql.query<{ table: string; column: string }>(
      `select c.relname as table, a.attname as column
       from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and format_type(a.atttypid, a.atttypmod) in ('json', 'jsonb')
       order by 1, 2`,
    )
    expect(rows.map((row) => key(row.table, row.column))).toEqual(Object.keys(JSONB_REVIEWED).sort())
  })

  test("is read by no API role", async () => {
    const { rows } = await sql.query<{ grantee: string }>(
      `select grantee from information_schema.role_table_grants
       where table_schema = 'public' and table_name in ('record_delete_tables', 'retired_codes', 'kept_code_discounts')
         and grantee in ('anon', 'authenticated', 'service_role')`,
    )
    expect(rows).toEqual([])
    const rls = await sql.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where oid in ('public.record_delete_tables'::regclass, 'public.retired_codes'::regclass, 'public.kept_code_discounts'::regclass) order by 1",
    )
    expect(rls.rows.every((row) => row.relrowsecurity)).toBe(true)
  })
})

describe("nothing else deletes", () => {
  test("no trigger fires on DELETE in public but the refusals", async () => {
    const { rows } = await sql.query<{ table: string; name: string; fn: string }>(
      `select c.relname as table, t.tgname as name, p.proname as fn
       from pg_trigger t
       join pg_class c on c.oid = t.tgrelid
       join pg_proc p on p.oid = t.tgfoid
       where c.relnamespace = 'public'::regnamespace and not t.tgisinternal and t.tgtype & 8 > 0
       order by 1, 2`,
    )
    const other = rows.filter(
      (t) =>
        !(t.name === "refuse_delete" && ["refuse_delete", "refuse_stream_delete"].includes(t.fn)) &&
        !(t.table === "audit_log" && t.name === "refuse_audit_log_change" && t.fn === "refuse_audit_log_change"),
    )
    expect(other).toEqual([])
    expect(rows.length).toBeGreaterThan(40)
  })

  test("only the delete functions start or finish a delete, and only the helpers touch the setting", async () => {
    const { rows } = await sql.query<{ name: string; source: string }>(
      "select p.proname as name, p.prosrc as source from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1",
    )
    expect(rows.filter((f) => f.source.includes("records.deleting")).map((f) => f.name).sort()).toEqual(ALLOWANCE_FUNCTIONS)
    const callers = rows.filter((f) => /\b(begin|finish)_record_delete\s*\(/.test(f.source) && !ALLOWANCE_FUNCTIONS.includes(f.name))
    expect(callers.map((f) => f.name).filter((name) => !DELETE_FUNCTIONS.includes(name))).toEqual([])
  })

  test("no function switches triggers off, and every set_config names its setting in the code", async () => {
    const { rows } = await sql.query<{ name: string; source: string }>(
      "select p.proname as name, p.prosrc as source from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1",
    )
    const code = (source: string) => source.replace(/--[^\n]*/g, "")
    expect(rows.filter((f) => /disable\s+trigger|session_replication_role/i.test(code(f.source))).map((f) => f.name)).toEqual([])
    expect(rows.filter((f) => /set_config\s*\(\s*[^'\s]/i.test(code(f.source))).map((f) => f.name)).toEqual([])
  })
})
