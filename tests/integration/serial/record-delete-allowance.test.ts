import type { Client } from "pg"
import { describe, expect, test } from "vitest"

import { inRolledBackTransaction, withoutLockWaits } from "../../support/db"
import { MANAGER } from "../../support/fixtures"

// The allowance (#645, spec #644 "Allowance", ADR 0012). refuse_delete() and
// refuse_audit_log_change() let a row-level DELETE through only while
// records.deleting names a kind that registers the table as deleted. With the
// setting empty every delete is refused as before; TRUNCATE and UPDATE are
// refused whatever it says. Serial: the truncates take whole tables, the
// audit log among them, before their refusal fires.

const SOME_ID = "0de1e7e0-0000-4000-8000-000000000645"

async function allow(sql: Client, setting: string): Promise<void> {
  await sql.query("select set_config('records.deleting', $1, true)", [setting])
}

// A group link for a year nobody uses, made in the test's transaction.
async function groupLink(sql: Client): Promise<string> {
  const { rows } = await sql.query<{ id: string }>(
    "insert into public.whatsapp_group_links (enrollment_year, url, set_by) values (2999, 'https://chat.whatsapp.com/Allowance645', $1) returning id",
    [MANAGER.id],
  )
  return rows[0].id
}

// An audit line of the kind given, made in the test's transaction.
async function auditLine(sql: Client, action = "update"): Promise<string> {
  const { rows } = await sql.query<{ id: string }>(
    "insert into public.audit_log (table_name, row_id, action, new_values, scope, actor_kind) values (case when $1 in ('insert', 'update') then 'leads' end, $2, $1, '{}', 'lead', 'system') returning id::text",
    [action, SOME_ID],
  )
  return rows[0].id
}

async function refusedTruncate(sql: Client, table: string): Promise<string> {
  try {
    await withoutLockWaits(sql, `truncate table public.${table}`)
  } catch (error) {
    await sql.query("rollback to savepoint without_lock_waits")
    return (error as Error).message
  }
  throw new Error(`truncate of ${table} went through`)
}

describe("with the setting empty", () => {
  test("every delete is refused, as before", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const link = await groupLink(sql)
      await expect(sql.query("delete from public.whatsapp_group_links where id = $1", [link])).rejects.toThrow("delete_refused")
    })
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const line = await auditLine(sql)
      await expect(sql.query("delete from public.audit_log where id = $1", [line])).rejects.toThrow("audit_log_is_append_only")
    })
    await inRolledBackTransaction(async (sql) => {
      await allow(sql, "")
      await expect(sql.query("delete from public.leads where id = (select id from public.leads limit 1)")).rejects.toThrow("delete_refused")
    })
  })
})

describe("with the setting naming a kind", () => {
  test("lets a row-level delete through on that kind's registered tables only", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const link = await groupLink(sql)
      await allow(sql, `group_link:${link}`)
      await sql.query("delete from public.whatsapp_group_links where id = $1", [link])
      expect((await sql.query("select 1 from public.whatsapp_group_links where id = $1", [link])).rowCount).toBe(0)
    })

    // Registered for another kind, or never registered: refused.
    for (const [setting, statement, error] of [
      ["group_link:" + SOME_ID, "delete from public.leads where id = (select id from public.leads limit 1)", "delete_refused"],
      ["promo_code:" + SOME_ID, "delete from public.whatsapp_group_links where enrollment_year = 2999", "delete_refused"],
      ["student:" + SOME_ID, `delete from public.staff_members where id = '${MANAGER.id}'`, "delete_refused"],
      ["student:" + SOME_ID, "delete from public.roles where id = (select role_id from public.staff_members where id = '" + MANAGER.id + "')", "delete_refused"],
      ["no_such_kind:" + SOME_ID, "delete from public.whatsapp_group_links where enrollment_year = 2999", "delete_refused"],
    ] as const) {
      await inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        await groupLink(sql)
        await allow(sql, setting)
        await expect(sql.query(statement), `${setting}: ${statement}`).rejects.toThrow(error)
      })
    }
  })

  test("lets an audit line go, but never a record_deleted or hosted_reset line", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const line = await auditLine(sql)
      await allow(sql, `student:${SOME_ID}`)
      await sql.query("delete from public.audit_log where id = $1", [line])
      expect((await sql.query("select 1 from public.audit_log where id = $1", [line])).rowCount).toBe(0)
    })
    for (const action of ["record_deleted", "hosted_reset"]) {
      await inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        const line = await auditLine(sql, action)
        await allow(sql, `student:${SOME_ID}`)
        await expect(sql.query("delete from public.audit_log where id = $1", [line]), action).rejects.toThrow("audit_log_is_append_only")
      })
    }
  })

  test("still refuses UPDATE of the audit log and of an append-only table", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const line = await auditLine(sql)
      await allow(sql, `student:${SOME_ID}`)
      await expect(sql.query("update public.audit_log set action = 'insert' where id = $1", [line])).rejects.toThrow("audit_log_is_append_only")
    })
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await allow(sql, `student:${SOME_ID}`)
      // follow_up_records is append-only and registered as deleted for
      // students: deleting is allowed, changing never.
      const { rows } = await sql.query<{ id: string }>("select id from public.follow_up_records limit 1")
      expect(rows.length).toBe(1)
      await expect(sql.query("update public.follow_up_records set comment = comment where id = $1", [rows[0].id])).rejects.toThrow(
        "update_refused",
      )
    })
  })

  test("still refuses TRUNCATE, of a registered table and of the audit log", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await allow(sql, `group_link:${SOME_ID}`)
      expect(await refusedTruncate(sql, "whatsapp_group_links")).toBe("delete_refused")
      await allow(sql, `student:${SOME_ID}`)
      expect(await refusedTruncate(sql, "audit_log")).toBe("audit_log_is_append_only")
    })
  })
})
