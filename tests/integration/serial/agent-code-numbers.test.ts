import { randomInt, randomUUID } from "node:crypto"
import { Client } from "pg"
import { describe, expect, test } from "vitest"

import { actAsStaff, inRolledBackTransaction } from "../../support/db"
import { MANAGER } from "../../support/fixtures"

// Discount codes in the v38 format (#404), held to ABC-123 (#462): three
// letters from the name, a hyphen, and the number after the highest any agent
// code holds (#521): ABC-123, then XYZ-124. Once 999 is held, the lowest
// number no agent holds; once every number is held, the lowest whose code is
// free. Creations at the same moment get different numbers without waiting
// for each other: each only tries the lock on a number another holds.
//
// Most tests start from no agent records at all (`onlyTestAgents`), in a
// rolled-back transaction, so the numbers they expect don't depend on other
// tests' agents. The tests with two connections commit nothing. They live in
// the serial folder because a creation elsewhere could take the numbers they
// expect.

function phone() {
  return `+2557${String(randomInt(10_000_000, 100_000_000))}`
}

async function signUp(sql: Client, fullName: string, code: string | null = null) {
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })])
  await sql.query("set local role service_role")
  const { rows } = await sql.query<{ answer: { outcome: string; code: string } }>(
    "select public.sign_up_marketing_agent($1, $2, null, $3, $4, $5) as answer",
    [fullName, phone(), `numbers-${randomUUID().slice(0, 8)}@example.test`, false, code],
  )
  await sql.query("reset role")
  return rows[0].answer
}

// As the Manager's Create agent and the import call it: with or without a typed code.
async function create(sql: Client, fullName: string, code: string | null = null): Promise<string> {
  await sql.query("select public.set_audit_actor('system')")
  const made = await sql.query<{ agent_id: string }>("select agent_id from public.create_agent_record($1, $2, null, null, $3, 'Pending', null)", [
    fullName,
    phone(),
    code,
  ])
  const { rows } = await sql.query<{ code: string }>("select code from public.marketing_agents where id = $1", [made.rows[0].agent_id])
  return rows[0].code
}

const numberOf = (code: string) => code.split("-")[1]

// Runs one statement past every trigger, so a code it saves holds no number
// lock: as if saved before #521, or by another transaction long finished.
async function pastTriggers(sql: Client, query: string, params: unknown[] = []) {
  await sql.query("set local session_replication_role = replica")
  try {
    return await sql.query<{ id: string }>(query, params)
  } finally {
    await sql.query("set local session_replication_role = origin")
  }
}

// Removes every agent record in `sql`'s rolled-back transaction, so the
// numbers held are only the test's own.
const onlyTestAgents = (sql: Client) => pastTriggers(sql, "delete from public.marketing_agents")

// Plants agent records with these codes, past every trigger.
async function plant(sql: Client, codes: string[]) {
  await pastTriggers(
    sql,
    `insert into public.marketing_agents (full_name, phone, code)
     select 'Planted Agent', '+2556' || lpad((row_number() over () + $2::int)::text, 8, '0'), c
     from unnest($1::text[]) c`,
    [codes, randomInt(0, 90_000_000)],
  )
}

const threeDigits = (n: number) => String(n).padStart(3, "0")
const codesFor = (letters: string, numbers: number[]) => numbers.map((n) => `${letters}-${threeDigits(n)}`)
const oneTo999 = Array.from({ length: 999 }, (_, i) => i + 1)

// Whether `sql`'s transaction holds the lock on number `n`.
async function holdsNumber(sql: Client, n: number) {
  const { rows } = await sql.query<{ held: boolean }>(
    `select exists (
       select 1 from pg_locks l
       where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1
         and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended('agent-code-number:' || $1::int, 0)
     ) as held`,
    [n],
  )
  return rows[0].held
}

// The Manager's import, confirmed as the check screen saw it: each row's
// expected verdict is its verdict now.
async function confirmImport(sql: Client, rows: { code: string; full_name: string }[]) {
  const sent = rows.map((row, i) => ({ sheet_row: i + 2, phone: null, whatsapp: null, email: null, ...row }))
  const { rows: checked } = await sql.query<{ rows: unknown }>(
    `select jsonb_agg(e.value || jsonb_build_object('expected', v.verdict)) as rows
     from jsonb_array_elements($1::jsonb) e
     join public.agent_import_verdicts($1::jsonb) v on v.sheet_row = (e.value ->> 'sheet_row')::integer`,
    [JSON.stringify(sent)],
  )
  await actAsStaff(sql, MANAGER.id)
  const { rows: answer } = await sql.query<{ answer: { outcome: string; created: number } }>(
    "select public.confirm_agent_import('agents-521.csv', $2, $1::jsonb) as answer",
    [JSON.stringify(checked[0].rows), sent.length],
  )
  await sql.query("reset role")
  return answer[0].answer
}

// A connection with its own open transaction, where a wait on a lock fails
// the test instead of passing late.
async function openTransaction() {
  const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  await sql.query("set statement_timeout = '5s'")
  await sql.query("begin")
  return sql
}

async function closeAll(...connections: Client[]) {
  for (const sql of connections) {
    await sql.query("rollback").catch(() => {})
    await sql.end()
  }
}

describe("the Discount code format", () => {
  test("every set of initials has 999 codes; when all are taken, the creation is refused", async () => {
    await inRolledBackTransaction(async (sql) => {
      await onlyTestAgents(sql)
      await plant(sql, codesFor("ZXQ", oneTo999))
      await expect(create(sql, "ZAWADI XENIA QUINN")).rejects.toThrow(/no_free_code/)
    })
  })

  test("a generated code whose twin a Promo code holds is skipped, and its number is not held", async () => {
    await inRolledBackTransaction(async (sql) => {
      await onlyTestAgents(sql)
      await plant(sql, ["QQQ-300"])
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("insert into public.promo_codes (code, name, amount) values ('ZXQ301', 'Twin of an agent code', 1000)")
      expect(await create(sql, "ZAWADI XENIA QUINN")).toBe("ZXQ-302")
      // Other creations may still take 301 for other letters.
      expect(await holdsNumber(sql, 301)).toBe(false)
      expect(await holdsNumber(sql, 302)).toBe(true)
    })
  })

  test("two sign-ups at the same moment get different numbers, and neither waits for the other", async () => {
    const a = await openTransaction()
    const b = await openTransaction()
    try {
      // The first is still open when the second signs up: the second gets
      // its number at once, a different one.
      const first = await signUp(a, `Amina Bakari Concurrent${randomUUID().slice(0, 4)}`)
      const second = await signUp(b, `Xavier Yusuf Concurrent${randomUUID().slice(0, 4)}`)
      expect(first.outcome).toBe("registered")
      expect(second.outcome).toBe("registered")
      expect(numberOf(second.code)).not.toBe(numberOf(first.code))
    } finally {
      await closeAll(a, b)
    }
  })
})

describe("a typed code and a sign-up saving the same number", () => {
  test("the import waits for the sign-up, then holds the number, so a later sign-up can't take it", async () => {
    const signing = await openTransaction()
    const importing = await openTransaction()
    const later = await openTransaction()
    try {
      const first = await signUp(signing, `Amina Bakari Held${randomUUID().slice(0, 4)}`)
      expect(first.outcome).toBe("registered")
      const held = numberOf(first.code)

      // The import brings a code with the number the open sign-up holds.
      const importDone = confirmImport(importing, [{ code: `QVW-${held}`, full_name: "QUDRA VUAI WEMA" }])
      const stillWaiting = await Promise.race([importDone.then(() => false), new Promise((resolve) => setTimeout(() => resolve(true), 500))])
      expect(stillWaiting).toBe(true)

      // The sign-up gives up; the import goes on, holding the number while open.
      await signing.query("rollback")
      expect(await importDone).toMatchObject({ outcome: "imported" })
      const second = await signUp(later, `Xavier Yusuf Held${randomUUID().slice(0, 4)}`)
      expect(second.outcome).toBe("registered")
      expect(numberOf(second.code)).not.toBe(held)
    } finally {
      await closeAll(signing, importing, later)
    }
  })
})
