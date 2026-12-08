import { randomUUID } from "node:crypto"

import { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { createAgent } from "@/lib/services/marketing-agents"

import { inRolledBackTransaction, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// The agent access switch (#188) against local Supabase. The seeds turn it on
// as `system`; tests that turn it off or on do so in a rolled-back
// transaction, so other tests always see it on.

async function asUser<T>(sql: Client, userId: string, query: string, params: unknown[] = []): Promise<T[]> {
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })])
  await sql.query("set local role authenticated")
  try {
    return (await sql.query(query, params)).rows as T[]
  } finally {
    await sql.query("reset role")
  }
}

async function userIdOf(sql: Client, staffId: string): Promise<string> {
  const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [staffId])
  return rows[0].user_id
}

describe("the agent access switch", () => {
  test("while it is off, an Approved agent gets no login", async () => {
    const address = `access-off-${randomUUID().slice(0, 8)}@example.test`
    const created = await createAgent(await signedIn(MANAGER), {
      fullName: `Access Off ${randomUUID().slice(0, 8)}`,
      phone: `07${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`,
      whatsapp: "",
      email: address,
      code: "",
    })
    expect(created.ok).toBe(true)
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("select public.set_agent_access(false)")
      await expect(
        sql.query(
          `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
             raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
           values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1, '', now(),
             '{}', '{}', now(), now(), '', '', '', '')`,
          [address],
        ),
      ).rejects.toThrow()
    })
  })

  test("it never changes a fee", async () => {
    // ADMSN-90431 carries the Approved seeded code BJN-402.
    await inRolledBackTransaction(async (sql) => {
      const admissions = await userIdOf(sql, ADMISSIONS.id)
      const amount = async () => ({
        rows: await asUser(sql, admissions, "select amount, discount_applied from public.expected_interview_amount('1ead0000-0000-4000-8000-000000000431')"),
      })
      const on = (await amount()).rows
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("select public.set_agent_access(false)")
      expect((await amount()).rows).toEqual(on)
      expect(on).toEqual([{ amount: 40000, discount_applied: true }])
    })
  })
})
