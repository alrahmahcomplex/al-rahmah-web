import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test } from "vitest"

import { agentWithLogin } from "../support/agent-students"
import { actAsStaff, anonClient, asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn, TEST_CAPTCHA_TOKEN } from "../support/db"
import { MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Delete records 3/4 (#647, spec #644, ADR 0012): a Marketing Agent, a Promo
// code, a Fee schedule and a WhatsApp group link. For each kind a full
// fixture puts a row in every table and column record_delete_tables
// registers for it; the delete must leave no row holding what it deleted or
// cleared, keep the dangling ones, and add exactly one audit line. A
// registry row with no fixture row here fails the test.

type Registered = { table: string; column: string; how: "deleted" | "cleared" | "dangling" | "blocks" }

async function registered(sql: Client, kind: string): Promise<Registered[]> {
  const { rows } = await sql.query<Registered>(
    `select replace(table_name::regclass::text, 'public.', '') as table, column_name as column, how
     from public.record_delete_tables where kind = $1 order by 1, 2`,
    [kind],
  )
  return rows
}

// For each registered table and column, the rows of the fixture holding the
// record there: a where clause over that table, with $1 the fixture.
type Holders = Record<string, (fixture: Record<string, string>) => string>

async function holding(sql: Client, holders: Holders, fixture: Record<string, string>): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const [key, where] of Object.entries(holders)) {
    const table = key.split(".")[0]
    const { rows } = await sql.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${where(fixture)}`)
    counts[key] = rows[0].n
  }
  return counts
}

// Every registered row is covered; deleted and cleared ones hold the record
// before and nothing after; dangling ones still hold it after.
async function expectFullDelete(
  sql: Client,
  kind: string,
  holders: Holders,
  fixture: Record<string, string>,
  remove: () => Promise<unknown>,
): Promise<void> {
  const registry = (await registered(sql, kind)).filter((r) => r.how !== "blocks")
  expect(Object.keys(holders).sort(), "a fixture row for every registered table and column").toEqual(
    registry.map((r) => `${r.table}.${r.column}`).sort(),
  )
  const before = await holding(sql, holders, fixture)
  for (const r of registry.filter((r) => r.how !== "dangling")) {
    expect(before[`${r.table}.${r.column}`], `${r.table}.${r.column} holds the record before`).toBeGreaterThan(0)
  }
  const { rows: mark } = await sql.query<{ id: string }>("select coalesce(max(id), 0)::text as id from public.audit_log")

  await remove()

  await sql.query("reset role")
  const after = await holding(sql, holders, fixture)
  for (const r of registry) {
    const n = after[`${r.table}.${r.column}`]
    if (r.how === "dangling") expect(n, `${r.table}.${r.column} still holds it`).toBeGreaterThan(0)
    else expect(n, `${r.table}.${r.column} holds nothing`).toBe(0)
  }
  const { rows: added } = await sql.query<{ action: string; row_id: string }>(
    "select action, row_id from public.audit_log where id > $1 and transaction_id = txid_current()",
    [mark[0].id],
  )
  expect(added).toEqual([{ action: "record_deleted", row_id: fixture.root }])
}

// A free Admission Number, drawn in the transaction.
const FREE_NUMBER =
  "(select 'ADMSN-' || lpad(n::text, 5, '0') from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1)"

async function newLead(sql: Client, { year = 2027, code = null as string | null, at = "now()" } = {}): Promise<string> {
  const { rows: contact } = await sql.query<{ id: string }>(
    "insert into public.guardian_contacts (full_name, phone, origin) values ('MWANAIDI DELETE', $1, 'front_desk') returning id",
    [`+2557${randomInt(10_000_000, 99_999_999)}`],
  )
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, referral_code, created_at)
     values (${FREE_NUMBER}, 'ZUHURA DELETE TEST', 'STD 3', $1, 'Day', 'Applied', $2, 'Mother', $3, ${at}) returning id`,
    [year, contact[0].id, code],
  )
  return rows[0].id
}

async function paidInterview(sql: Client, leadId: string, amount: number): Promise<void> {
  await sql.query(
    `insert into public.interviews (lead, serial_number, serial_year, registered_by, fee_status, locked_amount, locked_discount_applied)
     values ($1, $2, 2027, $3, 'Paid', $4, true)`,
    [leadId, randomInt(500_000, 900_000), MANAGER.id, amount],
  )
}

async function reApplication(sql: Client, leadId: string, code: string): Promise<void> {
  await sql.query(
    `insert into public.re_applications (lead_id, submission_key, contact_name, relationship, phone_as_sent, phone, student_name, class_name, enrollment_year, day_or_boarding, discount_code)
     values ($1, gen_random_uuid(), 'MWANAIDI DELETE', 'Mother', '0712000647', public.normalize_phone('0712000647'), 'ZUHURA DELETE TEST', 'STD 3', 2027, 'Day', $2)`,
    [leadId, code],
  )
}

// A login in auth.users, made as the database owner with the sign-up guard
// skipped: the fixture links it to its agent row itself.
async function authUser(sql: Client): Promise<string> {
  await sql.query("set local session_replication_role = replica")
  const { rows } = await sql.query<{ id: string }>(
    `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
     values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1, '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
     returning id`,
    [`delete-${randomUUID().slice(0, 8)}@example.test`],
  )
  await sql.query("set local session_replication_role = origin")
  return rows[0].id
}

// Random capitals, for names that must hold letters only.
function letters(n = 5): string {
  return Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
}

function mobile(): string {
  return `07${randomInt(10_000_000, 99_999_999)}`
}

// A Pending agent made as the Admission form makes one.
async function pendingAgent(sql: Client, fullName: string): Promise<{ id: string; code: string }> {
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })])
  const made = await sql.query<{ id: string }>(
    "select agent_id as id from public.create_agent_record($1, $2, null, null, null, 'Pending', null)",
    [fullName, mobile()],
  )
  const { rows } = await sql.query<{ id: string; code: string }>("select id, code from public.marketing_agents where id = $1", [made.rows[0].id])
  await sql.query("select set_config('request.jwt.claims', '', true)")
  return rows[0]
}

// Runs `work` as the Super Admin's session, inside a savepoint: a refusal
// rolls the savepoint back, so the transaction carries on as the owner.
async function asSuperAdmin<T>(sql: Client, work: () => Promise<T>): Promise<T> {
  await sql.query("savepoint as_admin")
  await actAsStaff(sql, SUPER_ADMIN.id)
  try {
    const result = await work()
    await sql.query("reset role")
    await sql.query("select set_config('request.jwt.claims', '', true)")
    await sql.query("release savepoint as_admin")
    return result
  } catch (error) {
    await sql.query("rollback to savepoint as_admin")
    throw error
  }
}

// A Recreated agent's chain (an old record with a detached login, a new one
// with its own), with a row in every table that holds an agent.
async function agentFixture(sql: Client) {
  await sql.query("select public.set_audit_actor('system')")
  const name = `Delete Kinds ${letters()}`
  const old = await pendingAgent(sql, name)
  const oldLogin = await authUser(sql)
  await sql.query("update public.marketing_agents set user_id = $2 where id = $1", [old.id, oldLogin])
  const recreated = await asSuperAdmin(sql, async () => {
    await sql.query("select public.approve_marketing_agent($1)", [old.id])
    // Retired first, so its login is detached (and banned), then Recreated.
    await sql.query("select public.change_marketing_agent_status($1, 'retired', 'Left for a while')", [old.id])
    const { rows } = await sql.query<{ r: { agent: { id: string } } }>(
      "select public.recreate_marketing_agent($1, $2, $3, null, null, 'Second record') as r",
      [old.id, name, mobile()],
    )
    await sql.query("select public.set_agent_interview_discount($1, 15000, 'A delete test')", [rows[0].r.agent.id])
    // The recreate's commit-time check runs here, as it would at its own
    // commit, not inside the delete later in this same transaction.
    await sql.query("set constraints public.check_recreated_agent immediate")
    await sql.query("set constraints public.check_recreated_agent deferred")
    return rows[0].r.agent.id
  })
  const login = await authUser(sql)
  await sql.query("update public.marketing_agents set user_id = $2 where id = $1", [recreated, login])

  const { rows: started } = await sql.query<{ id: string }>(
    "insert into public.agent_events (agent_id, kind, result, email) values ($1, 'invite', 'started', 'agent647@example.test') returning id",
    [recreated],
  )
  await sql.query("insert into public.agent_events (agent_id, kind, result, attempt_id) values ($1, 'invite', 'sent', $2)", [recreated, started[0].id])
  const { rows: attempt } = await sql.query<{ id: string }>(
    `insert into public.agent_confirm_attempts (agent_id, browser_digest, state, expires_at, new_agent, record_only, invite_event)
     values ($1, repeat('a', 64), 'matched', now() + interval '1 hour', false, false, $2) returning id`,
    [recreated, started[0].id],
  )
  await sql.query(
    "insert into public.agent_confirm_numbers (attempt_id, digest, tries, expires_at) values ($1, repeat('b', 64), 0, now() + interval '10 minutes')",
    [attempt[0].id],
  )
  await sql.query("insert into public.agent_confirm_misses (agent_id, kind) values ($1, 'names')", [recreated])
  const { rows: claim } = await sql.query<{ id: string }>(
    "insert into public.agent_email_claims (agent_id, outcome, full_name, email) values ($1, 'pending', 'Delete Kinds', 'claim647@example.test') returning id",
    [recreated],
  )
  await sql.query(
    "insert into public.agent_email_claims (agent_id, claim_id, outcome, email, decided_by) values ($1, $2, 'rejected', 'claim647@example.test', $3)",
    [recreated, claim[0].id, MANAGER.id],
  )
  await sql.query(
    "insert into public.agent_sign_in_removals (agent_id, signed_in_with, close_email, removed_by) values ($1, 'old647@example.test', false, $2)",
    [old.id, MANAGER.id],
  )
  await sql.query(
    "insert into public.sms_sends (kind, to_phone, agent_id, tz_day, result, parts) values ('self_confirm', '+255712000647', $1, public.tanzania_today(), 'reserved', 1)",
    [recreated],
  )

  // Students: one with no Paid interview, one Paid, both carrying the code.
  const unpaid = await newLead(sql, { code: old.code })
  const paid = await newLead(sql, { code: old.code })
  await paidInterview(sql, paid, 35000)
  await reApplication(sql, unpaid, old.code)
  // Another agent who typed this agent's code when signing up.
  const other = await pendingAgent(sql, `Other Kinds ${letters()}`)
  await sql.query("update public.marketing_agents set typed_code = $2 where id = $1", [other.id, old.code])

  // Every history row of the chain, whose audit lines go with it.
  const { rows: history } = await sql.query<{ ids: string }>(
    `select array_agg(id)::text as ids from (
       select id from public.agent_status_changes where agent_id = any ($1) or new_agent_id = any ($1)
       union all select id from public.agent_events where agent_id = any ($1)
       union all select id from public.agent_email_claims where agent_id = any ($1)
       union all select id from public.agent_sign_in_removals where agent_id = any ($1)
       union all select id from public.discount_amount_changes where agent_id = any ($1)
     ) h`,
    [[recreated, old.id]],
  )

  return { root: recreated, old: old.id, code: old.code, name, unpaid, paid, oldLogin, login, other: other.id, history: history[0].ids }
}

const AGENT_HOLDERS: Holders = {
  "agent_confirm_attempts.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "agent_confirm_attempts.invite_event": (f) => `invite_event in (select id from public.agent_events where agent_id = '${f.root}')`,
  "agent_confirm_misses.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "agent_confirm_numbers.attempt_id": (f) => `attempt_id in (select id from public.agent_confirm_attempts where agent_id = '${f.root}')`,
  "agent_detached_logins.status_change_id": (f) => `user_id = '${f.oldLogin}'`,
  "agent_email_claims.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "agent_email_claims.claim_id": (f) => `claim_id is not null and agent_id = '${f.root}'`,
  "agent_events.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "agent_events.attempt_id": (f) => `attempt_id is not null and agent_id = '${f.root}'`,
  "agent_sign_in_removals.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "agent_status_changes.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "agent_status_changes.code": (f) => `code = '${f.code}'`,
  "agent_status_changes.new_agent_id": (f) => `new_agent_id = '${f.root}'`,
  "agent_status_changes.old_agent_id": (f) => `old_agent_id = '${f.old}'`,
  "audit_log.row_id": (f) =>
    `(row_id in ('${f.root}', '${f.old}') or row_id = any ('${f.history}'::uuid[])) and action <> 'record_deleted'`,
  "discount_amount_changes.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
  "kept_code_discounts.code": (f) => `code = '${f.code}'`,
  "leads.referral_code": (f) => `referral_code = '${f.code}'`,
  "marketing_agents.code": (f) => `code = '${f.code}'`,
  "marketing_agents.id": (f) => `id in ('${f.root}', '${f.old}')`,
  "marketing_agents.typed_code": (f) => `typed_code = '${f.code}'`,
  "re_applications.discount_code": (f) => `discount_code = '${f.code}'`,
  "sms_sends.agent_id": (f) => `agent_id in ('${f.root}', '${f.old}')`,
}

const deleteAgent = (sql: Client, id: string, confirm: string | null, { reason = "Signed up twice", dryRun = false } = {}) =>
  sql.query<{ r: Preview }>("select public.delete_marketing_agent($1, $2, $3, $4) as r", [id, reason, confirm, dryRun])

type Preview = {
  kind: string
  name: string
  confirm_text: string
  identity: Record<string, unknown>
  blocked: boolean
  deleted: { item: string; count: number }[]
  used_by: { item: string; count: number }[]
  kept: { item: string; count: number }[]
}

describe("deleting a Marketing Agent", () => {
  test("takes the whole chain, its history and sign-ins, keeps an unpaid student's discount and retires the code", async () => {
    await inRolledBackTransaction(async (sql) => {
      const f = await agentFixture(sql)
      const before = await asSuperAdmin(sql, async () => {
        const { rows } = await sql.query<{ amount: number }>("select amount from public.expected_interview_amount($1)", [f.unpaid])
        return rows[0].amount
      })

      // The dry run changes nothing and answers the preview.
      const preview = await asSuperAdmin(sql, async () => (await deleteAgent(sql, f.root, null, { reason: "", dryRun: true })).rows[0].r)
      expect(preview).toMatchObject({
        kind: "marketing_agent",
        name: f.name,
        confirm_text: f.name,
        blocked: false,
        identity: { code: f.code, records: 2, students: 2, amount: 15000 },
        used_by: [],
        kept: [
          { item: "students", count: 2 },
          { item: "unpaid_discounts", count: 1 },
        ],
      })
      expect(preview.deleted).toContainEqual({ item: "agent", count: 2 })
      expect(preview.deleted).toContainEqual({ item: "sign_in", count: 2 })

      await expectFullDelete(sql, "marketing_agent", AGENT_HOLDERS, f, () =>
        asSuperAdmin(sql, () => deleteAgent(sql, f.root, f.name.toLowerCase())),
      )

      // The sign-ins are gone, sessions and all.
      const { rows: logins } = await sql.query("select id from auth.users where id = any ($1)", [[f.oldLogin, f.login]])
      expect(logins).toEqual([])
      // One line, with the facts and no copied row.
      const { rows: line } = await sql.query<{ new_values: Record<string, unknown>; scope: string }>(
        "select new_values, scope from public.audit_log where action = 'record_deleted' and row_id = $1",
        [f.root],
      )
      expect(line).toEqual([
        {
          scope: "lead",
          new_values: {
            kind: "marketing_agent",
            name: f.name,
            number: f.code,
            status: "Approved",
            students: 2,
            amount: 15000,
            rows_deleted: expect.any(Number),
            reason: "Signed up twice",
          },
        },
      ])

      // The unpaid student keeps the amount; the paid one gets no row.
      const kept = await sql.query("select lead_id, kind, amount_off from public.kept_code_discounts where code = $1", [f.code])
      expect(kept.rows).toEqual([{ lead_id: f.unpaid, kind: "agent", amount_off: 15000 }])
      const after = await asSuperAdmin(sql, async () => {
        const { rows } = await sql.query<{ amount: number }>("select amount from public.expected_interview_amount($1)", [f.unpaid])
        return rows[0].amount
      })
      expect(after).toBe(before)

      // A family typing the code on a new form gets nothing off.
      const fresh = await newLead(sql, { code: f.code })
      const typed = await asSuperAdmin(sql, async () =>
        (await sql.query("select state, amount_off from public.lead_interview_discount($1)", [fresh])).rows,
      )
      expect(typed).toEqual([{ state: "unrecognised", amount_off: 0 }])
      expect((await sql.query("select 1 from public.code_discount($1)", [f.code])).rowCount).toBe(0)

      // Signing up again gives a new code, never the old one.
      const again = await pendingAgent(sql, f.name)
      expect(again.code).not.toBe(f.code)

      // A second press finds the line.
      await expect(asSuperAdmin(sql, () => deleteAgent(sql, f.root, f.name))).rejects.toThrow("already_deleted")
    })
  })

  test("never deletes a sign-in a staff member or another agent holds", async () => {
    await inRolledBackTransaction(async (sql) => {
      const f = await agentFixture(sql)
      // Shared logins can't be made through the app; set them straight,
      // past the login guards.
      const { rows: staff } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [MANAGER.id])
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.marketing_agents set user_id = $2 where id = $1", [f.root, staff[0].user_id])
      await sql.query("update public.marketing_agents set user_id = $2 where id = $1", [f.other, f.oldLogin])
      await sql.query("set local session_replication_role = origin")

      const preview = await asSuperAdmin(sql, async () => (await deleteAgent(sql, f.root, null, { reason: "", dryRun: true })).rows[0].r)
      expect(preview.deleted).toContainEqual({ item: "sign_in", count: 0 })
      await asSuperAdmin(sql, () => deleteAgent(sql, f.root, f.name))

      const { rows: logins } = await sql.query<{ id: string }>("select id from auth.users where id = any ($1) order by id", [[staff[0].user_id, f.oldLogin]])
      expect(logins.map((r) => r.id)).toEqual([staff[0].user_id, f.oldLogin].sort())
      expect((await sql.query("select 1 from public.staff_members where id = $1 and user_id = $2", [MANAGER.id, staff[0].user_id])).rowCount).toBe(1)
      expect((await sql.query("select 1 from public.marketing_agents where id = $1 and user_id = $2", [f.other, f.oldLogin])).rowCount).toBe(1)
    })
  })

  test("checks the permission, the reason and the name before anything else", async () => {
    const reachOnly = await createThrowawayStaff(["agents.approve"])
    const deleteOnly = await createThrowawayStaff(["records.delete"])
    await inRolledBackTransaction(async (sql) => {
      const f = await agentFixture(sql)
      for (const staff of [reachOnly, deleteOnly]) {
        await sql.query("savepoint refused")
        await actAsStaff(sql, staff.id)
        await expect(deleteAgent(sql, f.root, f.name, { dryRun: true }), staff.name).rejects.toThrow("not_permitted")
        await sql.query("rollback to savepoint refused")
      }
      for (const [reason, confirm, error] of [
        ["  ", f.name, "reason_required"],
        ["x".repeat(301), f.name, "reason_too_long"],
        ["Signed up twice", "SOMEONE ELSE", "confirm_mismatch"],
        ["Signed up twice", null, "confirm_mismatch"],
      ] as const) {
        await sql.query("savepoint refused")
        await expect(asSuperAdmin(sql, () => deleteAgent(sql, f.root, confirm, { reason })), error).rejects.toThrow(error)
        await sql.query("rollback to savepoint refused")
      }
      await expect(asSuperAdmin(sql, () => deleteAgent(sql, randomUUID(), "X", { dryRun: true }))).rejects.toThrow("not_found")
    })
  })

  // Committed: a real sign-in against Auth, so the agent is gone for good.
  test("leaves a deleted agent unable to sign in", async () => {
    const agent = await agentWithLogin()
    const { email, password } = agent
    const userId = (await asSystem((sql) => sql.query<{ user_id: string }>("select user_id from public.marketing_agents where id = $1", [agent.id]))).rows[0].user_id
    const signIn = () => anonClient().auth.signInWithPassword({ email, password, options: { captchaToken: TEST_CAPTCHA_TOKEN } })
    expect((await signIn()).error).toBeNull()

    const admin = await signedIn(SUPER_ADMIN)
    const { data: held } = await admin.from("marketing_agents").select("full_name").eq("id", agent.id).single()
    const removed = await admin.rpc("delete_marketing_agent", { agent_id: agent.id, reason: "A test agent", confirm: held?.full_name, dry_run: false })
    expect(removed.error).toBeNull()

    expect((await signIn()).error).not.toBeNull()
    expect((await secretClient().auth.admin.getUserById(userId)).data.user).toBeNull()
  })
})

// ---------------------------------------------------------------------------

async function promoFixture(sql: Client) {
  await sql.query("select public.set_audit_actor('system')")
  const code = `DEL${randomInt(10_000, 99_999)}`
  const id = await asSuperAdmin(sql, async () => {
    await sql.query("select public.create_promo_code('Delete test promo', $1, 20000, null, null)", [code])
    return (await sql.query<{ id: string }>("select id from public.promo_codes where code = $1", [code])).rows[0].id
  })
  // Sent after the code was made, so it counts.
  const unpaid = await newLead(sql, { code, at: "now() + interval '1 minute'" })
  const paid = await newLead(sql, { code, at: "now() + interval '1 minute'" })
  await paidInterview(sql, paid, 30000)
  await reApplication(sql, unpaid, code)
  const other = await pendingAgent(sql, `Promo Kinds ${letters()}`)
  await sql.query("update public.marketing_agents set typed_code = $2 where id = $1", [other.id, code])
  return { root: id, code, unpaid, paid }
}

const PROMO_HOLDERS: Holders = {
  "audit_log.row_id": (f) => `row_id = '${f.root}' and action <> 'record_deleted'`,
  "discount_amount_changes.promo_code_id": (f) => `promo_code_id = '${f.root}'`,
  "kept_code_discounts.code": (f) => `code = '${f.code}'`,
  "leads.referral_code": (f) => `referral_code = '${f.code}'`,
  "marketing_agents.typed_code": (f) => `typed_code = '${f.code}'`,
  "promo_codes.code": (f) => `code = '${f.code}'`,
  "promo_codes.id": (f) => `id = '${f.root}'`,
  "re_applications.discount_code": (f) => `discount_code = '${f.code}'`,
}

describe("deleting a Promo code", () => {
  test("takes the code and its amount history, keeps an unpaid student's discount and retires the code", async () => {
    await inRolledBackTransaction(async (sql) => {
      const f = await promoFixture(sql)
      const remove = (confirm: string, dryRun = false) =>
        asSuperAdmin(sql, async () =>
          (await sql.query<{ r: Preview }>("select public.delete_promo_code($1, 'Made by mistake', $2, $3) as r", [f.root, confirm, dryRun])).rows[0].r,
        )
      expect(await remove("", true)).toMatchObject({
        kind: "promo_code",
        name: f.code,
        confirm_text: f.code,
        blocked: false,
        identity: { code: f.code, label: "Delete test promo", amount: 20000, students: 2, status: "active" },
        kept: [
          { item: "students", count: 2 },
          { item: "unpaid_discounts", count: 1 },
        ],
      })

      await expectFullDelete(sql, "promo_code", PROMO_HOLDERS, f, () => remove(f.code.toLowerCase()))

      const kept = await sql.query("select lead_id, kind, amount_off, holder_name from public.kept_code_discounts where code = $1", [f.code])
      expect(kept.rows).toEqual([{ lead_id: f.unpaid, kind: "promo", amount_off: 20000, holder_name: "Delete test promo" }])
      const { rows: line } = await sql.query<{ new_values: Record<string, unknown>; scope: string }>(
        "select new_values, scope from public.audit_log where action = 'record_deleted' and row_id = $1",
        [f.root],
      )
      expect(line).toEqual([
        {
          scope: "staff_admin",
          new_values: {
            kind: "promo_code",
            name: "Delete test promo",
            number: f.code,
            status: "active",
            students: 2,
            amount: 20000,
            rows_deleted: expect.any(Number),
            reason: "Made by mistake",
          },
        },
      ])

      const fresh = await newLead(sql, { code: f.code, at: "now() + interval '2 minutes'" })
      const typed = await asSuperAdmin(sql, async () =>
        (await sql.query("select state, amount_off from public.lead_interview_discount($1)", [fresh])).rows,
      )
      expect(typed).toEqual([{ state: "unrecognised", amount_off: 0 }])
      // The code can't be made again, as a Promo code or an agent's.
      await expect(
        asSuperAdmin(sql, () => sql.query("select public.create_promo_code('Again', $1, 1000, null, null)", [f.code])),
      ).rejects.toThrow("code_taken")
    })
  })

  test("needs records.delete and discount_codes.manage", async () => {
    const reachOnly = await createThrowawayStaff(["discount_codes.manage"])
    await inRolledBackTransaction(async (sql) => {
      const f = await promoFixture(sql)
      await actAsStaff(sql, reachOnly.id)
      await expect(sql.query("select public.delete_promo_code($1, null, null, true)", [f.root])).rejects.toThrow("not_permitted")
    })
  })
})

// ---------------------------------------------------------------------------

// A year at most 2100 (interviews and serial counters stop there) that
// nothing holds, read in the test's transaction. Below the claimed fee
// years (tests/support/fee-years.ts).
async function freeYear(sql: Client): Promise<number> {
  const { rows } = await sql.query<{ y: number }>(
    `select y from generate_series(2001, 2049) y
     where not exists (select 1 from public.fee_schedules f where f.enrollment_year = y)
       and not exists (select 1 from public.leads l where l.enrollment_year = y)
       and not exists (select 1 from public.whatsapp_group_links g where g.enrollment_year = y)
       and not exists (select 1 from public.whatsapp_group_invitations i where i.enrollment_year = y)
       and not exists (select 1 from public.interviews i where i.serial_year = y)
       and not exists (select 1 from public.interview_serial_counters c where c.enrollment_year = y)
       and not exists (select 1 from public.re_applications r where r.enrollment_year = y)
       and not exists (select 1 from public.seat_calls c where c.enrollment_year = y)
       and not exists (select 1 from public.lost_seats ls where ls.enrollment_year = y)
       and not exists (select 1 from public.stream_requests r where r.enrollment_year = y)
     order by random() limit 1`,
  )
  if (!rows[0]) throw new Error("no free year from 2001 to 2049")
  return rows[0].y
}

async function feeFixture(sql: Client) {
  await sql.query("select public.set_audit_actor('system')")
  const year = await freeYear(sql)
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.fee_schedules (enrollment_year, first_share, second_share, third_share, first_due, second_due, third_due, minimum_deposit, pre_form_one_day_fee, pre_form_one_boarding_fee)
     values ($1, 40, 30, 30, make_date($1 - 1, 12, 1), make_date($1, 4, 1), make_date($1, 8, 1), 100000, 200000, 300000) returning id`,
    [year],
  )
  await sql.query(
    "insert into public.fee_band_amounts (enrollment_year, band, day_fee, boarding_fee) select $1, b, 1000000, 2000000 from unnest(enum_range(null::public.fee_band)) b",
    [year],
  )
  await sql.query("insert into public.class_seats (enrollment_year, class_name, day_or_boarding, seats) values ($1, 'STD 3', 'Day', 30)", [year])
  const { rows: stream } = await sql.query<{ id: string }>(
    "insert into public.streams (enrollment_year, class_name, label, takes, seats, position) values ($1, 'STD 3', 'A', 'Mixed', 30, 1) returning id",
    [year],
  )
  await sql.query("insert into public.whatsapp_group_links (enrollment_year, url, set_by) values ($1, 'https://chat.whatsapp.com/Delete647', $2)", [
    year,
    MANAGER.id,
  ])
  await sql.query("insert into public.interview_serial_counters (enrollment_year, last_number) values ($1, 4)", [year])
  // A child of another year waiting on a retry in this one.
  const other = await newLead(sql)
  await sql.query("insert into public.seat_sync_queue (lead_id, cause, retry, retry_year, retry_class) values ($1, 'payment', true, $2, 'STD 3')", [
    other,
    year,
  ])
  return { root: rows[0].id, year: String(year), stream: stream[0].id, other }
}

const FEE_HOLDERS: Holders = {
  "audit_log.row_id": (f) => `row_id = '${f.root}' and action <> 'record_deleted'`,
  "class_seats.enrollment_year": (f) => `enrollment_year = ${f.year}`,
  "fee_band_amounts.enrollment_year": (f) => `enrollment_year = ${f.year}`,
  "fee_schedules.enrollment_year": (f) => `enrollment_year = ${f.year}`,
  "fee_schedules.id": (f) => `id = '${f.root}'`,
  "interview_serial_counters.enrollment_year": (f) => `enrollment_year = ${f.year}`,
  "seat_sync_queue.retry_year": (f) => `retry_year = ${f.year}`,
  "streams.enrollment_year": (f) => `enrollment_year = ${f.year}`,
  "whatsapp_group_links.enrollment_year": (f) => `enrollment_year = ${f.year}`,
}

// One row that uses the year, for each column registered as blocking it,
// and the item the refusal names.
const FEE_BLOCKERS: Record<string, { item: string; setup: (f: Record<string, string>) => string }> = {
  "leads.enrollment_year": {
    item: "students",
    setup: (f) =>
      `select set_config('app.current_student_path', 'import', true); insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key) select ${FREE_NUMBER}, 'BLOCKING PUPIL', 'STD 3', ${f.year}, 'Day', 'Interviewed', true, 'STD 2', 'blocking pupil'`,
  },
  "re_applications.enrollment_year": {
    item: "re_applications",
    setup: (f) =>
      `insert into public.re_applications (lead_id, submission_key, contact_name, relationship, phone_as_sent, phone, student_name, class_name, enrollment_year, day_or_boarding) values ('${f.other}', gen_random_uuid(), 'X', 'Mother', '0712000647', '+255712000647', 'X', 'STD 3', ${f.year}, 'Day')`,
  },
  "seat_placements.stream_id": {
    item: "placed_or_waiting",
    setup: (f) =>
      `update public.seat_placements set stream_id = '${f.stream}', waiting_since = null, waiting_xid = null, waiting_year = null, waiting_class = null where lead_id = '${f.other}'; insert into public.seat_placements (lead_id, stream_id, cause) select '${f.other}', '${f.stream}', 'payment' where not exists (select 1 from public.seat_placements where lead_id = '${f.other}')`,
  },
  "seat_placements.waiting_year": {
    item: "placed_or_waiting",
    setup: (f) =>
      `insert into public.seat_placements (lead_id, cause, waiting_since, waiting_xid, waiting_year, waiting_class) select '${f.other}', 'payment', now(), pg_current_xact_id(), ${f.year}, 'STD 3' where not exists (select 1 from public.seat_placements where lead_id = '${f.other}'); update public.seat_placements set stream_id = null, waiting_since = now(), waiting_xid = pg_current_xact_id(), waiting_year = ${f.year}, waiting_class = 'STD 3' where lead_id = '${f.other}'`,
  },
  "streams.brought_up_from": {
    item: "next_year_streams",
    setup: (f) =>
      `insert into public.fee_schedules (enrollment_year, first_share, second_share, third_share, first_due, second_due, third_due, minimum_deposit, pre_form_one_day_fee, pre_form_one_boarding_fee) values (${f.year} + 1, 40, 30, 30, make_date(${f.year}, 12, 1), make_date(${f.year} + 1, 4, 1), make_date(${f.year} + 1, 8, 1), 100000, 200000, 300000) on conflict do nothing; insert into public.streams (enrollment_year, class_name, label, takes, seats, position, brought_up_from) values (${f.year} + 1, 'STD 4', 'Q', 'Mixed', 30, 99, '${f.stream}')`,
  },
  "stream_requests.enrollment_year": {
    item: "stream_requests",
    setup: (f) =>
      `insert into public.stream_requests (enrollment_year, class_name, need, lead_id, requested_by) values (${f.year}, 'STD 3', 'Girls', '${f.other}', '${MANAGER.id}')`,
  },
  "stream_requests.resolved_by_stream_id": {
    item: "stream_requests",
    setup: (f) =>
      `insert into public.stream_requests (enrollment_year, class_name, need, lead_id, requested_by, resolved_at, resolved_by_stream_id) values (${f.year}, 'STD 3', 'Girls', '${f.other}', '${MANAGER.id}', now(), '${f.stream}')`,
  },
  "lost_seats.enrollment_year": {
    item: "lost_seats",
    setup: (f) =>
      `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule) values ('${f.other}', ${f.year}, 'STD 3', 'A', 'Mixed', '${f.other}', (select id from public.school_fee_payments limit 1), 'whole_fee')`,
  },
  "lost_seats.stream_id": {
    item: "lost_seats",
    setup: (f) =>
      `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule) values ('${f.other}', ${f.year}, 'STD 3', '${f.stream}', 'A', 'Mixed', '${f.other}', (select id from public.school_fee_payments limit 1), 'whole_fee')`,
  },
  "seat_calls.enrollment_year": {
    item: "seat_calls",
    setup: (f) =>
      `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id) values ('${f.other}', ${f.year}, 'orange', 'no_date', '${MANAGER.id}', gen_random_uuid())`,
  },
  "whatsapp_group_invitations.enrollment_year": {
    item: "invitations",
    setup: (f) =>
      `insert into public.whatsapp_group_invitations (lead_id, enrollment_year, url, template_version, channel, sibling_lead_ids, sent_by) values ('${f.other}', ${f.year}, 'https://chat.whatsapp.com/Delete647', 'group_invitation_v1', 'whatsapp', '{}', '${MANAGER.id}')`,
  },
  "interviews.serial_year": {
    item: "interviews",
    setup: (f) =>
      `insert into public.interviews (lead, serial_number, serial_year, registered_by) values ('${f.other}', 5, ${f.year}, '${MANAGER.id}')`,
  },
}

const deleteFees = (sql: Client, id: string, confirm: string | null, dryRun = false) =>
  sql.query<{ r: Preview }>("select public.delete_fee_schedule($1, 'Wrong year', $2, $3) as r", [id, confirm, dryRun])

describe("deleting a Fee schedule", () => {
  test("takes the bands, class seats, empty streams and the year's link while nothing uses the year", async () => {
    await inRolledBackTransaction(async (sql) => {
      const f = await feeFixture(sql)
      const preview = await asSuperAdmin(sql, async () => (await deleteFees(sql, f.root, null, true)).rows[0].r)
      expect(preview).toMatchObject({
        kind: "fee_schedule",
        name: f.year,
        confirm_text: f.year,
        blocked: false,
        used_by: [],
        identity: { year: Number(f.year), bands: 4 },
        deleted: [
          { item: "fee_bands", count: 4 },
          { item: "class_seats", count: 1 },
          { item: "streams", count: 1, seats: 30 },
          { item: "group_link", count: 1 },
        ],
      })
      await expectFullDelete(sql, "fee_schedule", FEE_HOLDERS, f, () => asSuperAdmin(sql, () => deleteFees(sql, f.root, f.year)))
      const { rows: line } = await sql.query("select new_values, scope from public.audit_log where action = 'record_deleted' and row_id = $1", [f.root])
      expect(line).toEqual([
        {
          scope: "payment",
          new_values: { kind: "fee_schedule", name: f.year, year: Number(f.year), rows_deleted: expect.any(Number), reason: "Wrong year" },
        },
      ])
    })
  })

  test("is refused in_use, and blocked in the dry run, by each thing that uses the year", async () => {
    await inRolledBackTransaction(async (sql) => {
      const f = await feeFixture(sql)
      const blocks = (await registered(sql, "fee_schedule")).filter((r) => r.how === "blocks").map((r) => `${r.table}.${r.column}`)
      expect(Object.keys(FEE_BLOCKERS).sort()).toEqual(blocks.sort())
      for (const [column, blocker] of Object.entries(FEE_BLOCKERS)) {
        await sql.query("savepoint blocker")
        await sql.query(blocker.setup(f))
        const preview = await asSuperAdmin(sql, async () => (await deleteFees(sql, f.root, null, true)).rows[0].r)
        expect(preview.blocked, column).toBe(true)
        expect(preview.used_by.map((u) => u.item), column).toContain(blocker.item)
        await expect(asSuperAdmin(sql, () => deleteFees(sql, f.root, f.year)), column).rejects.toThrow("in_use")
        await sql.query("rollback to savepoint blocker")
      }
    })
  })

  test("needs records.delete and payments.record", async () => {
    const reachOnly = await createThrowawayStaff(["payments.record", "payments.view"])
    await inRolledBackTransaction(async (sql) => {
      const f = await feeFixture(sql)
      await actAsStaff(sql, reachOnly.id)
      await expect(deleteFees(sql, f.root, null, true)).rejects.toThrow("not_permitted")
    })
  })
})

// ---------------------------------------------------------------------------

describe("deleting a WhatsApp group link", () => {
  test("takes the link and its history; invitations already sent stay", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const year = await freeYear(sql)
      const lead = await newLead(sql, { year })
      const link = await asSuperAdmin(sql, async () => {
        await sql.query("select public.set_group_link($1, 'https://chat.whatsapp.com/First647', null)", [year])
        await sql.query("select public.set_group_link($1, 'https://chat.whatsapp.com/Second647', 'https://chat.whatsapp.com/First647')", [year])
        return (await sql.query<{ id: string }>("select id from public.whatsapp_group_links where enrollment_year = $1", [year])).rows[0].id
      })
      const { rows: invitation } = await sql.query<{ id: string }>(
        "insert into public.whatsapp_group_invitations (lead_id, enrollment_year, url, template_version, channel, sibling_lead_ids, sent_by) values ($1, $2, 'https://chat.whatsapp.com/First647', 'group_invitation_v1', 'whatsapp', '{}', $3) returning id",
        [lead, year, MANAGER.id],
      )
      const f = { root: link, year: String(year) }
      const remove = (confirm: string, dryRun = false) =>
        asSuperAdmin(sql, async () =>
          (await sql.query<{ r: Preview }>("select public.delete_group_link($1, 'Wrong group', $2, $3) as r", [link, confirm, dryRun])).rows[0].r,
        )
      expect(await remove("", true)).toMatchObject({
        kind: "group_link",
        name: f.year,
        blocked: false,
        identity: { year, url: "https://chat.whatsapp.com/Second647" },
        kept: [
          { item: "invitations", count: 1 },
          { item: "students", count: 1 },
        ],
      })
      await expect(remove("2000")).rejects.toThrow("confirm_mismatch")

      await expectFullDelete(
        sql,
        "group_link",
        {
          "audit_log.row_id": (x) => `row_id = '${x.root}' and action <> 'record_deleted'`,
          "whatsapp_group_links.id": (x) => `id = '${x.root}'`,
        },
        f,
        () => remove(f.year),
      )
      expect((await sql.query("select 1 from public.whatsapp_group_invitations where id = $1", [invitation[0].id])).rowCount).toBe(1)
      // The Audit line keeps the link the year last had.
      const { rows: line } = await sql.query<{ new_values: Record<string, unknown> }>(
        "select new_values from public.audit_log where row_id = $1 and action = 'record_deleted'",
        [link],
      )
      expect(line[0].new_values).toEqual({
        kind: "group_link",
        name: f.year,
        year,
        link: "https://chat.whatsapp.com/Second647",
        rows_deleted: 3,
        reason: "Wrong group",
      })
      await expect(asSuperAdmin(sql, () => remove(f.year))).rejects.toThrow("already_deleted")
    })
  })

  test("needs records.delete and group_links.manage", async () => {
    const deleteOnly = await createThrowawayStaff(["records.delete"])
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const { rows } = await sql.query<{ id: string }>(
        "insert into public.whatsapp_group_links (enrollment_year, url, set_by) values ($1, 'https://chat.whatsapp.com/Perm647', $2) returning id",
        [await freeYear(sql), MANAGER.id],
      )
      await actAsStaff(sql, deleteOnly.id)
      await expect(sql.query("select public.delete_group_link($1, null, null, true)", [rows[0].id])).rejects.toThrow("not_permitted")
    })
  })
})
