import { randomInt } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test } from "vitest"

import { actAsStaff, inOneSnapshot, inRolledBackTransaction, unusedAdmissionNumber } from "../support/db"
import { SUPER_ADMIN } from "../support/fixtures"
import { FUNCTIONS } from "./api-surface"

// Delete records 1/4 (#645, spec #644 "Codes and numbers" and "Audit line"):
// a deleted student's Admission Number and a deleted agent's or Promo code's
// code are never given out again, and the helpers every delete function uses
// write the one line the audit keeps.

async function retire(sql: Client, kind: "admission_number" | "discount_code", value: string): Promise<void> {
  await sql.query("select public.retire_code($1, $2)", [kind, value])
}

describe("a retired Admission Number", () => {
  // Each generator draws ADMSN- and five random digits and draws again on a
  // taken number. random() is seeded: the test runs the generator once to see
  // the number that seed gives, undoes it, retires that number and runs it
  // again from the same seed. The student must get another number.
  const GENERATORS = [
    "public.create_lead(start_kind text, existing_contact_id uuid, new_contact jsonb, student_details jsonb, visited_on date, also_check_phones text[])",
  ]
  for (const signature of GENERATORS) {
    const name = signature.slice("public.".length, signature.indexOf("("))
    test(`is never drawn again by ${name}, which draws the next number instead`, async () => {
      const entry = FUNCTIONS[signature]
      expect(entry, signature).toBeDefined()
      const params = signature
        .slice(signature.indexOf("(") + 1, -1)
        .split(", ")
        .map((p) => ({ name: p.slice(0, p.indexOf(" ")), type: p.slice(p.indexOf(" ") + 1) }))

      // One snapshot: leads that tests alongside commit meanwhile don't show
      // up as made by this call.
      await inOneSnapshot(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        if (entry.setup) await sql.query(entry.setup)
        const values: (string | null)[] = []
        for (const p of params) {
          const { rows } = await sql.query<{ v: string | null }>(`select (${entry.args[p.name]})::text as v`)
          values.push(rows[0].v)
        }
        await sql.query("select set_config('audit.actor_kind', '', true)")

        const seed = Math.random() * 2 - 1
        const made = async (): Promise<string[]> => {
          const before = await sql.query<{ n: string[] }>("select coalesce(array_agg(admission_number), '{}') as n from public.leads")
          await actAsStaff(sql, SUPER_ADMIN.id)
          await sql.query("select setseed($1)", [seed])
          await sql.query(`select public.${name}(${params.map((p, i) => `${p.name} => $${i + 1}::${p.type}`).join(", ")})`, values)
          await sql.query("reset role")
          const { rows } = await sql.query<{ admission_number: string }>(
            "select admission_number from public.leads where admission_number <> all ($1::text[])",
            [before.rows[0].n],
          )
          return rows.map((row) => row.admission_number)
        }

        await sql.query("savepoint first_run")
        const first = await made()
        expect(first).toHaveLength(1)
        await sql.query("rollback to savepoint first_run")

        await retire(sql, "admission_number", first[0])
        const second = await made()
        expect(second).toHaveLength(1)
        expect(second[0]).not.toBe(first[0])
      })
    })
  }
})

describe("a retired code", () => {
  test("is passed by when an agent's code is made up, and refused when typed for an agent or a Promo code", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const make = async (code: string | null) => {
        const phone = `07${randomInt(10, 99)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`
        const { rows } = await sql.query<{ agent_id: string }>(
          "select agent_id from public.create_agent_record('Retiro Coder Testi', $1, null, null, $2, 'Pending', null)",
          [phone, code],
        )
        return (await sql.query<{ code: string }>("select code from public.marketing_agents where id = $1", [rows[0].agent_id])).rows[0].code
      }

      await sql.query("savepoint before_agent")
      const wouldGet = await make(null)
      await sql.query("rollback to savepoint before_agent")

      await retire(sql, "discount_code", wouldGet)
      const got = await make(null)
      expect(got).not.toBe(wouldGet)
      expect(got.slice(0, 3)).toBe(wouldGet.slice(0, 3))

      // An agent's code is typed with its hyphen; a Promo code may drop it.
      await sql.query("savepoint typed")
      expect(await make(wouldGet).catch((e) => e)).toMatchObject({ message: "code_taken" })
      await sql.query("rollback to savepoint typed")
      for (const typed of [wouldGet, wouldGet.replace("-", "")]) {
        await sql.query("savepoint typed")
        const forPromo = await sql
          .query("insert into public.promo_codes (code, name, amount) values ($1, 'Retired promo', 5000)", [typed])
          .catch((e) => e)
        expect(forPromo, typed).toMatchObject({ message: "code_taken" })
        await sql.query("rollback to savepoint typed")
      }
    })
  })
})

describe("the delete helpers", () => {
  const ID = "0de1e7e0-0000-4000-8000-000000000646"

  async function begin(sql: Client, reason: string | null, confirm: string | null, dryRun = false, kind = "student", id = ID) {
    return sql.query<{ previous: string }>("select public.begin_record_delete($1, $2, $3, $4, 'ASHA JUMA', $5) as previous", [
      kind,
      id,
      reason,
      confirm,
      dryRun,
    ])
  }

  test("write the one line the audit keeps, put the setting back, and refuse the record a second time", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('staff', $1)", [SUPER_ADMIN.id])
      const number = await unusedAdmissionNumber()
      await sql.query("select set_config('records.deleting', 'fee_schedule:outer', true)")
      const { previous } = (await begin(sql, "Entered twice", "ASHA JUMA")).rows[0]
      expect(previous).toBe("fee_schedule:outer")

      const details = { name: "ASHA JUMA", number, class: "STD 3", status: "Applied", reason: "Entered twice" }
      await sql.query("savepoint s")
      await expect(
        sql.query("select public.finish_record_delete('student', $1, $2, $3)", [ID, { ...details, phone: "0712000000" }, previous]),
      ).rejects.toThrow("invalid")
      await sql.query("rollback to savepoint s")
      await expect(sql.query("select public.finish_record_delete('promo_code', $1, $2, $3)", [ID, details, previous])).rejects.toThrow(
        "not_deleting",
      )
      await sql.query("rollback to savepoint s")

      const line = (await sql.query<{ id: string }>("select public.finish_record_delete('student', $1, $2, $3)::text as id", [ID, details, previous]))
        .rows[0].id
      expect((await sql.query("select current_setting('records.deleting') as s")).rows[0].s).toBe("fee_schedule:outer")
      const { rows } = await sql.query(
        "select table_name, row_id, lead_id, action, old_values, new_values, scope, actor_kind, actor_staff_id from public.audit_log where id = $1",
        [line],
      )
      expect(rows).toEqual([
        {
          table_name: null,
          row_id: ID,
          lead_id: null,
          action: "record_deleted",
          old_values: null,
          new_values: { kind: "student", ...details },
          scope: "lead",
          actor_kind: "staff",
          actor_staff_id: SUPER_ADMIN.id,
        },
      ])

      await sql.query("savepoint after_line")
      await expect(begin(sql, "Again", "ASHA JUMA")).rejects.toThrow("already_deleted")
      await sql.query("rollback to savepoint after_line")

      // Audit search finds the line by the number it held, and names it.
      await actAsStaff(sql, SUPER_ADMIN.id)
      for (const record of [number, number.toLowerCase(), ID]) {
        const found = await sql.query<{ row_id: string; admission_number: string; action: string }>(
          "select row_id, admission_number, action from public.audit_entries(record => $1)",
          [record],
        )
        expect(found.rows, record).toEqual([{ row_id: ID, admission_number: number, action: "record_deleted" }])
      }
    })
  })
})
