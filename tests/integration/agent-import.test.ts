import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { confirmationOf, withChanges, type AgentImportRow } from "@/lib/agent-import"
import { toCsv } from "@/lib/import"
import { checkAgentImportFile, confirmAgentImport } from "@/lib/services/agent-import"
import { createAgent } from "@/lib/services/marketing-agents"

import { anonClient, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Importing agents from a CSV (#190), through the Manager's services against
// local Supabase. Every agent is the test's own, with invented names,
// numbers, codes and emails; counts are scoped to each test's own rows.

const HEADER = ["Code", "Full name", "Mobile", "WhatsApp", "Email"]

function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000))}`
}
const asE164 = (local: string) => `+255${local.slice(1)}`

// An ABC-123 code no record is likely to hold: I, two letters and three digits.
function freshCode() {
  const letter = () => String.fromCharCode(65 + randomInt(0, 26))
  return `I${letter()}${letter()}-${randomInt(100, 1000)}`
}

const tag = () => randomUUID().slice(0, 8)
const name = (stem: string) => `${stem} ${tag()}`
const email = () => `import-${tag()}@example.test`
const fileName = () => `agents-${tag()}.csv`

function csv(rows: string[][]): Uint8Array {
  return new TextEncoder().encode(toCsv([HEADER, ...rows]))
}

type Fixture = { id: string; fullName: string; code: string; phone: string; local: string; email: string | null }

async function existingAgent(options: { email?: string } = {}): Promise<Fixture> {
  const fullName = name("Zawadi Stored")
  const local = phone()
  const code = freshCode()
  const created = await createAgent(await signedIn(MANAGER), { fullName, phone: local, code, email: options.email ?? null })
  if (!created.ok || created.data.kind !== "created") throw new Error(`setup failed: ${JSON.stringify(created)}`)
  return { id: created.data.agent.id, fullName, code, phone: asE164(local), local, email: options.email ?? null }
}

async function check(rows: string[][], file = fileName()) {
  const checked = await checkAgentImportFile(await signedIn(MANAGER), file, csv(rows))
  if (!checked.ok) throw new Error(`check failed: ${JSON.stringify(checked.error)}`)
  return checked.data
}

async function agentsWithPhones(phones: string[]) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query(
          "select id, full_name, phone, whatsapp, email, code, status::text, approved_by, import_batch_id, user_id from public.marketing_agents where phone = any($1) and retired_at is null order by phone",
          [phones],
        )
      ).rows,
  )
}

async function batchesNamed(file: string) {
  return inRolledBackTransaction(async (sql) => (await sql.query("select * from public.import_batches where file_name = $1", [file])).rows)
}

describe("Seam 1: confirming an import", () => {
  test("a row that changes between the check and confirm sends the Manager back with that row marked, and nothing is saved", async () => {
    const steady = { code: freshCode(), local: phone() }
    const moving = { code: freshCode(), local: phone() }
    const noEmail = await existingAgent()
    const file = fileName()
    const checked = await check(
      [
        [steady.code, name("Baraka Steady"), steady.local, "", ""],
        [moving.code, name("Imani Moving"), moving.local, "", ""],
        [noEmail.code, noEmail.fullName, noEmail.local, "", email()],
      ],
      file,
    )
    expect(checked.rows.map((row) => row.class)).toEqual(["create", "create", "email-to-add"])

    // Someone else adds an agent with the second row's mobile, and an email
    // for the third row's agent, after the check.
    const taker = await createAgent(await signedIn(MANAGER), { fullName: name("Taker"), phone: moving.local })
    if (!taker.ok || taker.data.kind !== "created") throw new Error("setup failed")
    const emailed = email()
    const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await sql.connect()
    try {
      await sql.query("begin")
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.marketing_agents set email = $1 where id = $2", [emailed, noEmail.id])
      await sql.query("commit")
    } finally {
      await sql.end()
    }

    const answer = await confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked))
    expect(answer.ok && answer.data.kind).toBe("changed")
    if (!answer.ok || answer.data.kind !== "changed") return
    const rows = withChanges(checked.rows, answer.data.changed)
    expect(rows.map((row) => [row.sheetRow, row.class, row.changed, row.reason])).toEqual([
      [2, "create", false, null],
      [3, "refused", true, `Mobile already belongs to ${taker.data.agent.fullName}, ${taker.data.agent.code}`],
      [4, "email-differs", true, "Email differs (not changed)"],
    ])
    // Nothing was saved: not the unchanged row, not a batch.
    expect(await agentsWithPhones([asE164(steady.local)])).toEqual([])
    expect(await batchesNamed(file)).toEqual([])

    // Confirming the rows as they now stand imports the one left to create.
    const again = await confirmAgentImport(await signedIn(MANAGER), confirmationOf({ fileName: file, rows }))
    expect(again).toMatchObject({ ok: true, data: { kind: "imported", created: 1, emailsAdded: 0, skipped: 2 } })
    expect(await agentsWithPhones([asE164(steady.local)])).toHaveLength(1)
  })

  test("all or nothing: a failure after some agents are created leaves none of them, and no batch", async () => {
    const noEmail = await existingAgent()
    const fresh = [phone(), phone(), phone()]
    const file = fileName()
    const checked = await check(
      [...fresh.map((local, i) => [freshCode(), name(`Pendo ${i}`), local, "", ""]), [noEmail.code, noEmail.fullName, noEmail.local, "", email()]],
      file,
    )

    // Hold the agent whose email the import adds, so confirm creates the
    // three new agents and then waits; give the agent an email meanwhile.
    const holder = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await holder.connect()
    try {
      await holder.query("begin")
      await holder.query("select public.set_audit_actor('system')")
      await holder.query("select 1 from public.marketing_agents where id = $1 for update", [noEmail.id])
      const confirming = confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked))
      await waitForLockWait(holder)
      await holder.query("update public.marketing_agents set email = $1 where id = $2", [email(), noEmail.id])
      await holder.query("commit")
      expect(await confirming).toEqual({ ok: false, error: { kind: "conflict" } })
    } finally {
      await holder.query("rollback").catch(() => {})
      await holder.end()
    }
    expect(await agentsWithPhones(fresh.map(asE164))).toEqual([])
    expect(await batchesNamed(file)).toEqual([])
  })

  test("the database re-checks what it is sent: unnormalised values and repeated values are refused", async () => {
    const local = phone()
    const checked = await check([[freshCode(), name("Rashidi Import"), local, "", ""]])
    const [row] = checked.rows
    const tampered = (change: Partial<AgentImportRow["normalized"]>, extra: AgentImportRow[] = []) =>
      confirmationOf({ fileName: checked.fileName, rows: [{ ...row, normalized: { ...row.normalized, ...change } }, ...extra] })
    const manager = await signedIn(MANAGER)
    expect(await confirmAgentImport(manager, tampered({ mobile: local }))).toEqual({ ok: false, error: { kind: "invalid" } })
    expect(await confirmAgentImport(manager, tampered({ code: row.normalized.code!.toLowerCase() }))).toEqual({ ok: false, error: { kind: "invalid" } })
    expect(await confirmAgentImport(manager, tampered({ fullName: ` ${row.normalized.fullName}` }))).toEqual({ ok: false, error: { kind: "invalid" } })
    const twin = { ...row, sheetRow: 3, normalized: { ...row.normalized, mobile: asE164(phone()) } }
    expect(await confirmAgentImport(manager, tampered({}, [twin]))).toEqual({ ok: false, error: { kind: "invalid" } })
    expect(await agentsWithPhones([asE164(local)])).toEqual([])
  })
})

describe("only three names and an ABC-123 code (#463)", () => {
  test("only the Manager's confirm of a claim may fill an empty mobile", async () => {
    const bare = { code: freshCode(), fullName: name("Zuhura Guard Import") }
    expect(await confirmAgentImport(await signedIn(MANAGER), confirmationOf(await check([[bare.code, bare.fullName, "", "", ""]])))).toMatchObject({
      ok: true,
    })
    const fill = (setting: string | null) =>
      inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        const { rows } = await sql.query<{ id: string }>("select id from public.marketing_agents where code = $1", [bare.code])
        if (setting !== null) await sql.query("select set_config('app.agent_fill_mobile', $1, true)", [setting === "self" ? rows[0].id : setting])
        return sql
          .query("update public.marketing_agents set phone = $1 where id = $2", [asE164(phone()), rows[0].id])
          .then(() => "filled", (error: Error) => error.message)
      })
    expect(await fill(null)).toBe("agent_locked")
    expect(await fill(randomUUID())).toBe("agent_locked")
    expect(await fill("self")).toBe("filled")
  })
})

describe("Seam 1: who may import", () => {
  test("Admissions Staff, the Accountant and a signed-out visitor are refused the check and confirm, and nothing is created", async () => {
    const local = phone()
    const rows = [[freshCode(), name("Refused Import"), local, "", ""]]
    const checked = await check(rows)
    for (const client of [await signedIn(ADMISSIONS), await signedIn(ACCOUNTANT), anonClient()]) {
      expect(await checkAgentImportFile(client, fileName(), csv(rows))).toEqual({ ok: false, error: { kind: "forbidden" } })
      expect(await confirmAgentImport(client, confirmationOf(checked))).toEqual({ ok: false, error: { kind: "forbidden" } })
    }
    expect(await agentsWithPhones([asE164(local)])).toEqual([])
  })
})

describe("an import and a Recreate at once", () => {
  test("an import adding an email to an agent while Recreate moves that agent to the same email: both finish, neither deadlocks", async () => {
    const stored = await existingAgent()
    const shared = email()
    const file = fileName()
    const checked = await check([[stored.code, stored.fullName, stored.local, "", shared]], file)
    expect(checked.rows.map((row) => row.class)).toEqual(["email-to-add"])

    // Hold the importer's own staff row, so confirm takes its phone and
    // email locks and then waits at the batch it records (whose imported_by
    // checks that row), before it updates the agent. The importer is a staff
    // member of the test's own, so no other test waits on the row. Confirm
    // runs under the API's statement timeout, so everything that needs a new
    // connection or a sign-in happens before the hold, and the hold has its
    // own short limit.
    const importer = await createThrowawayStaff(["agents.approve"])
    const manager = await signedIn(importer)
    const holder = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await holder.connect()
    try {
      // sessionOf closes its own connection if it fails.
      const recreating = await sessionOf(MANAGER)
      let confirming: ReturnType<typeof confirmAgentImport> | undefined
      let recreate: Promise<unknown> | undefined
      try {
        const recreatingPid = (recreating as unknown as { processID: number }).processID
        await holder.query("begin")
        await holder.query("select 1 from public.staff_members where id = $1 for update", [importer.id])
        const holdUntil = performance.now() + HOLD_LIMIT_MS
        const confirmRequest = confirmAgentImport(manager, confirmationOf(checked))
        confirming = confirmRequest
        const confirmPid = await confirmWaitingWithEmailLock(holder, shared, holdUntil)

        // Recreate moves the agent to a new mobile with the email the import
        // is adding, and waits for the import's email lock.
        const recreateQuery = recreating
          .query("select public.recreate_marketing_agent($1, $2, $3, null, $4, 'New number') as r", [stored.id, stored.fullName, phone(), shared])
          .then(
            (result) => ({ ok: true as const, result }),
            (error: unknown) => ({ ok: false as const, error }),
          )
        recreate = recreateQuery
        await waitingOnEmailLockOf(holder, recreatingPid, confirmPid, shared, holdUntil)
        await holder.query("commit")

        // A deadlock would end one of them with 40P01; a lost wake-up would end
        // confirm with the statement timeout.
        const confirmed = await confirmRequest
        if (!confirmed.ok) throw new Error(`confirm failed: ${JSON.stringify(confirmed.error)}`)
        expect(confirmed).toMatchObject({ ok: true, data: { kind: "imported", emailsAdded: 1 } })
        const recreated = await recreateQuery
        if (!recreated.ok) throw recreated.error
        await recreating.query("commit")
      } finally {
        // On every path: release the row first so confirm and Recreate can
        // finish, let Recreate settle and roll its transaction back, then let
        // the confirm request settle, so nothing commits after the test ends.
        await holder.query("rollback").catch(() => {})
        await recreate
        await recreating.query("rollback").catch(() => {})
        await recreating.end().catch(() => {})
        await confirming?.catch(() => {})
      }
    } finally {
      await holder.end().catch(() => {})
    }
    const current = await inRolledBackTransaction(
      async (sql) => (await sql.query("select email from public.marketing_agents where code = $1 and retired_at is null", [stored.code])).rows,
    )
    expect(current).toEqual([{ email: shared }])
  })
})

// Waits until a session is blocked on a lock `holder` holds.
async function waitForLockWait(holder: Client) {
  const { rows } = await holder.query<{ pid: number }>("select pg_backend_pid() as pid")
  for (let i = 0; i < 100; i++) {
    const waiting = await holder.query("select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))", [rows[0].pid])
    if (waiting.rowCount) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error("confirm never waited for the held agent")
}

// A direct connection acting as `person`'s signed-in session, as the API
// would, for holding a transaction open while another one runs.
async function sessionOf(person: { id: string }) {
  const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  try {
    // A deadlock or a lost wake-up fails the test instead of hanging it.
    await sql.query("set statement_timeout = '15s'")
    await sql.query("begin")
    const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [person.id])
    await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: rows[0].user_id, role: "authenticated" })])
    return sql
  } catch (error) {
    // Ending the connection rolls back the transaction it opened.
    await sql.end().catch(() => {})
    throw error
  }
}

// How long a test may hold a lock that confirm waits on: well under the 8s
// statement timeout the API gives a signed-in session, so a slow runner fails
// here, by name, and not as a confirm timeout.
const HOLD_LIMIT_MS = 3000

// lock_login_email's advisory key for `address`, split as pg_locks shows a
// bigint key: the high 32 bits in classid, the low in objid.
const EMAIL_LOCK = `
  with k as (select hashtextextended('login-email:' || lower(btrim($1::text)), 0) as k)
  select 1 from k where l.locktype = 'advisory'
    and l.classid::bigint = (k.k >> 32) & 4294967295
    and l.objid::bigint = k.k & 4294967295`

// Polls `query` on `watcher`, the connection holding the lock, until it
// returns a row or `until` passes. Each poll runs under a statement timeout of
// the time left, so a stalled poll cannot hold the lock past `until`, and a
// row that arrives late still fails.
async function pollFor<T extends object>(watcher: Client, query: string, values: unknown[], until: number, what: string): Promise<T> {
  const late = () => new Error(`${what} within ${HOLD_LIMIT_MS} ms`)
  for (;;) {
    const left = Math.floor(until - performance.now())
    if (left <= 0) throw late()
    await watcher.query(`set local statement_timeout = ${left}`)
    let rows: T[]
    try {
      rows = (await watcher.query<T>(query, values)).rows
    } catch (error) {
      if ((error as { code?: string }).code === "57014") throw late()
      throw error
    }
    if (performance.now() > until) throw late()
    if (rows.length) {
      await watcher.query("set local statement_timeout to default")
      return rows[0]
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

// Waits until confirm holds `address`'s email lock and waits on the staff
// row the watcher holds. Returns confirm's backend pid.
async function confirmWaitingWithEmailLock(watcher: Client, address: string, until: number) {
  const row = await pollFor<{ pid: number }>(
    watcher,
    `select w.pid from pg_locks w
     where not w.granted and pg_backend_pid() = any(pg_blocking_pids(w.pid))
       and exists (select 1 from pg_locks l where l.pid = w.pid and l.granted and exists (${EMAIL_LOCK}))`,
    [address],
    until,
    "confirm did not take the email lock and wait on the importer's row",
  )
  return row.pid
}

// Waits until backend `pid` waits on `address`'s email lock, held by `holderPid`.
async function waitingOnEmailLockOf(watcher: Client, pid: number, holderPid: number, address: string, until: number) {
  await pollFor(
    watcher,
    `select 1 from pg_locks l
     where l.pid = $2 and not l.granted and $3 = any(pg_blocking_pids($2)) and exists (${EMAIL_LOCK})`,
    [address, pid, holderPid],
    until,
    "Recreate did not wait on confirm's email lock",
  )
}
