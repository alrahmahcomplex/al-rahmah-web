import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { confirmationOf, withChanges, type AgentImportRow } from "@/lib/agent-import"
import { toCsv } from "@/lib/import"
import {
  checkAgentImportFile,
  confirmAgentImport,
  getAgentImport,
  listAgentImports,
  type AgentImportCheck,
} from "@/lib/services/agent-import"
import { changeAgentStatus, createAgent, listAgents } from "@/lib/services/marketing-agents"

import { anonClient, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Importing agents from a CSV (#190), through the Manager's services against
// local Supabase. Every agent is the test's own, with invented names,
// numbers, codes and emails; counts are scoped to each test's own rows.

const MAILPIT = "http://127.0.0.1:55424"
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

const rowAt = (check: AgentImportCheck, sheetRow: number) => check.rows.find((row) => row.sheetRow === sheetRow) as AgentImportRow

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

async function mailTo(address: string): Promise<number> {
  const response = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)
  if (!response.ok) throw new Error(`Mailpit answered ${response.status}`)
  const found = (await response.json()) as { messages_count?: number; messages?: unknown[] }
  return found.messages?.length ?? found.messages_count ?? 0
}

describe("Seam 1: the check screen classifies each row against the agents stored", () => {
  test("to create, already present, email to add, email differs, mobile differs and each stored-data refusal", async () => {
    const present = await existingAgent()
    const noEmail = await existingAgent()
    const hasEmail = await existingAgent({ email: email() })
    const otherMobile = await existingAgent()
    const otherName = await existingAgent()
    const retired = await existingAgent()
    const retiredDone = await changeAgentStatus(await signedIn(MANAGER), retired.id, "retire", "Test: wrong record")
    if (!retiredDone.ok) throw new Error("could not retire")
    const mobileHolder = await existingAgent()
    const newMobile = phone()
    const noMobileCode = freshCode()
    const storedNoMobileRow = await existingAgent()

    const checked = await check([
      [freshCode(), "Neema Ali Import", newMobile, "", ""], // 2 create
      // Case and extra spaces never matter.
      [present.code.toLowerCase(), `  ${present.fullName.toUpperCase().replace(" ", "   ")} `, present.local, "", ""], // 3 present
      [noEmail.code, noEmail.fullName, noEmail.local, "", email()], // 4 email to add
      [hasEmail.code, hasEmail.fullName, hasEmail.local, "", email()], // 5 email differs
      [otherMobile.code, otherMobile.fullName, phone(), "", ""], // 6 mobile differs
      [otherName.code, "Someone Else Entirely", phone(), "", ""], // 7 code exists
      [retired.code, retired.fullName, phone(), "", ""], // 8 retired code
      [freshCode(), "Rehema Ali Import", mobileHolder.local, "", ""], // 9 mobile taken
      [freshCode(), "Salma Ali Import", phone(), "", MANAGER.email.toUpperCase()], // 10 email in use by staff
      [freshCode(), "Tumaini Import", "", "", ""], // 11 two names, the file's own check
      [noMobileCode, "Zuhura Ali Import", "", "", ""], // 12 create, with no mobile (#463)
      [storedNoMobileRow.code, storedNoMobileRow.fullName, "", "", ""], // 13 present: matched by code and name, no mobile given
    ])

    expect(rowAt(checked, 2)).toMatchObject({ class: "create", reason: null, normalized: { mobile: asE164(newMobile) } })
    expect(rowAt(checked, 3)).toMatchObject({ class: "present", agent: { id: present.id } })
    expect(rowAt(checked, 4)).toMatchObject({ class: "email-to-add", agent: { id: noEmail.id, email: null } })
    expect(rowAt(checked, 5)).toMatchObject({ class: "email-differs", reason: "Email differs (not changed)", agent: { email: hasEmail.email } })
    expect(rowAt(checked, 6)).toMatchObject({ class: "mobile-differs", reason: "Mobile differs (not changed)", agent: { phone: otherMobile.phone } })
    expect(rowAt(checked, 7)).toMatchObject({ class: "refused", reason: `Code exists as ${otherName.fullName}` })
    expect(rowAt(checked, 8)).toMatchObject({ class: "refused", reason: "Code belongs to a retired record (use Recreate)" })
    expect(rowAt(checked, 9)).toMatchObject({ class: "refused", reason: `Mobile already belongs to ${mobileHolder.fullName}, ${mobileHolder.code}` })
    expect(rowAt(checked, 10)).toMatchObject({ class: "refused", reason: "Email already in use" })
    expect(rowAt(checked, 11)).toMatchObject({ class: "refused", reason: "Needs three names", verdict: null })
    expect(rowAt(checked, 12)).toMatchObject({ class: "create", reason: null, normalized: { mobile: null, whatsapp: null, email: null } })
    expect(rowAt(checked, 13)).toMatchObject({ class: "present", agent: { id: storedNoMobileRow.id } })

    // The check saves nothing.
    expect(await agentsWithPhones([asE164(newMobile)])).toEqual([])
  })
})

describe("Seam 1: confirming an import", () => {
  test("creates each new agent Approved by the Manager with the batch, adds each missing email, and records the batch", async () => {
    const noEmail = await existingAgent()
    const present = await existingAgent()
    const first = { code: freshCode(), fullName: name("Upendo Import"), local: phone(), email: email() }
    const second = { code: freshCode(), fullName: name("Vumilia Import"), local: phone(), whatsapp: phone() }
    const addedEmail = email()
    const file = fileName()

    const checked = await check(
      [
        [first.code, first.fullName, first.local, "", first.email.toUpperCase()],
        [second.code, second.fullName, second.local, second.whatsapp, ""],
        [noEmail.code, noEmail.fullName, noEmail.local, "", addedEmail],
        [present.code, present.fullName, present.local, "", ""],
        ["", "No Code", phone(), "", ""],
      ],
      file,
    )
    const done = await confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked))
    expect(done).toEqual({ ok: true, data: { kind: "imported", batchId: expect.any(String), created: 2, emailsAdded: 1, skipped: 2 } })
    if (!done.ok || done.data.kind !== "imported") return
    const { batchId } = done.data

    expect(await agentsWithPhones([asE164(first.local), asE164(second.local)])).toEqual(
      [
        {
          full_name: first.fullName,
          phone: asE164(first.local),
          whatsapp: null,
          email: first.email,
          code: first.code,
        },
        {
          full_name: second.fullName,
          phone: asE164(second.local),
          whatsapp: asE164(second.whatsapp),
          email: null,
          code: second.code,
        },
      ]
        .sort((a, b) => a.phone.localeCompare(b.phone))
        .map((row) => ({ ...row, id: expect.any(String), status: "Approved", approved_by: MANAGER.id, import_batch_id: batchId, user_id: null })),
    )
    const [updated] = await agentsWithPhones([noEmail.phone])
    expect(updated).toMatchObject({ email: addedEmail, import_batch_id: null })

    // The batch: kind, file, who, when and the counts.
    expect(await batchesNamed(file)).toEqual([
      {
        id: batchId,
        kind: "agents",
        file_name: file,
        imported_by: MANAGER.id,
        imported_at: expect.any(Date),
        row_count: 5,
        created_count: 2,
        updated_count: 1,
        skipped_count: 2,
      },
    ])

    // Every write is audited as the Manager, the batch included.
    const audit = await inRolledBackTransaction(
      async (sql) =>
        (
          await sql.query(
            `select table_name, action, actor_kind::text, actor_staff_id from public.audit_log
             where (table_name = 'import_batches' and row_id = $1)
                or (table_name = 'marketing_agents' and row_id in (select id from public.marketing_agents where import_batch_id = $1 or id = $2))
             order by table_name, action`,
            [batchId, noEmail.id],
          )
        ).rows,
    )
    expect(audit.filter((row) => row.table_name === "import_batches")).toEqual([
      { table_name: "import_batches", action: "insert", actor_kind: "staff", actor_staff_id: MANAGER.id },
    ])
    expect(audit.filter((row) => row.table_name === "marketing_agents" && row.action === "update")).toEqual([
      { table_name: "marketing_agents", action: "update", actor_kind: "staff", actor_staff_id: MANAGER.id },
    ])
    expect(audit.filter((row) => row.table_name === "marketing_agents" && row.action === "insert")).toHaveLength(3)
    expect(audit.every((row) => row.actor_kind === "staff" && row.actor_staff_id === MANAGER.id)).toBe(true)

    // The Agents list filters by the import; the import is listed.
    const listed = await listAgents(await signedIn(MANAGER), { status: "all", importBatchId: batchId, page: 1 })
    expect(listed.ok && listed.data.agents.map((agent) => agent.code).sort()).toEqual([first.code, second.code].sort())
    const imports = await listAgentImports(await signedIn(ADMISSIONS))
    expect(imports.ok && imports.data.find((batch) => batch.id === batchId)).toEqual({
      id: batchId,
      fileName: file,
      importedAt: expect.any(String),
      importedBy: MANAGER.name,
      rowCount: 5,
      createdCount: 2,
      updatedCount: 1,
      skippedCount: 2,
    })
    expect(await getAgentImport(await signedIn(MANAGER), batchId)).toMatchObject({ ok: true, data: { id: batchId } })
  })

  test("sends no email: nothing reaches the mail server and no login is made for an imported email", async () => {
    const noEmail = await existingAgent()
    const created = { code: freshCode(), local: phone(), email: email() }
    const added = email()
    const checked = await check([
      [created.code, name("Wema Import"), created.local, "", created.email],
      [noEmail.code, noEmail.fullName, noEmail.local, "", added],
    ])
    const done = await confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked))
    expect(done).toMatchObject({ ok: true, data: { kind: "imported", created: 1, emailsAdded: 1 } })

    // Give an email anything sent a moment to arrive.
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(await mailTo(created.email)).toBe(0)
    expect(await mailTo(added)).toBe(0)
    const logins = await inRolledBackTransaction(
      async (sql) => (await sql.query("select id from auth.users where lower(email) = any($1)", [[created.email, added]])).rows,
    )
    expect(logins).toEqual([])
  })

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

  test("checking the same file again after a saved confirm finds every row already present, and confirming creates nothing", async () => {
    const noEmail = await existingAgent()
    const fresh = { code: freshCode(), fullName: name("Tumaini Import"), local: phone(), email: email() }
    const addedEmail = email()
    const file = fileName()
    const rows = [
      [fresh.code, fresh.fullName, fresh.local, "", fresh.email],
      [noEmail.code, noEmail.fullName, noEmail.local, "", addedEmail],
    ]
    const manager = await signedIn(MANAGER)

    // The confirm saves; the Manager never hears back, then checks the file again.
    const saved = await confirmAgentImport(manager, confirmationOf(await check(rows, file)))
    expect(saved).toMatchObject({ ok: true, data: { kind: "imported", created: 1, emailsAdded: 1 } })

    const again = await check(rows, file)
    expect(again.rows.map((row) => row.class)).toEqual(["present", "present"])
    expect(await confirmAgentImport(manager, confirmationOf(again))).toEqual({ ok: false, error: { kind: "nothing-to-import" } })
    expect(await agentsWithPhones([asE164(fresh.local)])).toHaveLength(1)
    expect(await batchesNamed(file)).toHaveLength(1)
  })
})

describe("only three names and an ABC-123 code (#463)", () => {
  test("an agent with no mobile, WhatsApp or email is imported by code and names alone", async () => {
    const bare = { code: freshCode(), fullName: name("Zuhura Bare Import") }
    const checked = await check([[bare.code, bare.fullName, "", "", ""]])
    expect(rowAt(checked, 2)).toMatchObject({ class: "create" })
    const done = await confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked))
    expect(done).toMatchObject({ ok: true, data: { kind: "imported", created: 1 } })
    if (!done.ok || done.data.kind !== "imported") return

    const stored = await inRolledBackTransaction(
      async (sql) =>
        (
          await sql.query("select full_name, phone, whatsapp, email, status::text, import_batch_id from public.marketing_agents where code = $1", [
            bare.code,
          ])
        ).rows,
    )
    expect(stored).toEqual([
      { full_name: bare.fullName, phone: null, whatsapp: null, email: null, status: "Approved", import_batch_id: done.data.batchId },
    ])
    // The Agents list reads it with no mobile.
    const listed = await listAgents(await signedIn(MANAGER), { importBatchId: done.data.batchId, page: 1 })
    expect(listed.ok && listed.data.agents.map((agent) => [agent.code, agent.phone])).toEqual([[bare.code, null]])
    // The search box finds it by code and by name, with no mobile to match.
    for (const query of [bare.code, bare.fullName]) {
      const found = await listAgents(await signedIn(MANAGER), { query, page: 1 })
      expect(found.ok && found.data.agents.map((agent) => agent.code)).toEqual([bare.code])
    }
  })

  test("every other way an agent is made still needs a mobile, and the table holds it", async () => {
    const created = await createAgent(await signedIn(MANAGER), { fullName: name("Hamisi No Mobile"), phone: "", code: freshCode() })
    expect(created).toMatchObject({ ok: false })
    const direct = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      return sql
        .query("insert into public.marketing_agents (full_name, code) values ('Direct No Mobile', $1)", [freshCode()])
        .then(() => "inserted", (error: Error) => error.message)
    })
    expect(direct).toMatch(/marketing_agents_phone_needed/)
  })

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

  test("no one writes import batches directly, and a signed-out visitor reads none", async () => {
    const manager = await signedIn(MANAGER)
    const { error } = await manager
      .from("import_batches")
      .insert({ kind: "agents", file_name: "x.csv", imported_by: MANAGER.id, row_count: 1, created_count: 1, updated_count: 0, skipped_count: 0 })
    expect(error).not.toBeNull()
    const read = await anonClient().from("import_batches").select("id")
    expect(read.data ?? []).toEqual([])
  })

  test("a batch never changes, and an agent's import never changes", async () => {
    const steady = phone()
    const checked = await check([[freshCode(), name("Stays Put"), steady, "", ""]])
    const done = await confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked))
    if (!done.ok || done.data.kind !== "imported") throw new Error("import failed")
    const { batchId } = done.data
    const refusals = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const errors: string[] = []
      for (const statement of [
        ["update public.import_batches set file_name = 'other.csv' where id = $1", [batchId]],
        ["delete from public.import_batches where id = $1", [batchId]],
        ["update public.marketing_agents set import_batch_id = null where import_batch_id = $1", [batchId]],
      ] as const) {
        await sql.query("savepoint s")
        try {
          await sql.query(statement[0], [...statement[1]])
          errors.push("none")
        } catch (error) {
          errors.push((error as Error).message)
        }
        await sql.query("rollback to savepoint s")
      }
      return errors
    })
    expect(refusals).toEqual(["update_refused", "delete_refused", "agent_locked"])
  })
})

describe("confirm at 1,000 rows", () => {
  test("runs as one statement within the statement timeout the API gives a signed-in session", async () => {
    const base = randomInt(10_000_000, 90_000_000)

    const timing = await inRolledBackTransaction(async (sql) => {
      // A code is ABC-123, so 1,000 codes take every number of one set of
      // letters: three letters no agent code, Promo code or lead uses yet.
      const { rows: free } = await sql.query<{ stem: string }>(
        `select c.stem from (
           select chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int) as stem
           from generate_series(1, 200)
         ) c
         where not exists (select 1 from public.marketing_agents a where left(a.code, 3) = c.stem)
           and not exists (select 1 from public.promo_codes p where left(p.code, 3) = c.stem)
           and not exists (select 1 from public.leads l where left(l.referral_code, 3) = c.stem)
         limit 1`,
      )
      const stem = free[0].stem
      const rows = Array.from({ length: 1000 }, (_, i) => ({
        sheet_row: i + 2,
        code: `${stem}-${String(i).padStart(3, "0")}`,
        full_name: `Timing Agent ${stem} ${i}`,
        phone: `+2557${String(base + i).padStart(8, "0")}`,
        whatsapp: null,
        email: `timing-${stem.toLowerCase()}-${i}@example.test`,
      }))
      const timeout = (
        await sql.query<{ setting: string }>(
          "select split_part(c, '=', 2) as setting from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticated' and c like 'statement_timeout=%'",
        )
      ).rows[0].setting
      const { rows: staff } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [MANAGER.id])
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: staff[0].user_id, role: "authenticated" })])
      await sql.query("set local role authenticated")
      await sql.query(`set local statement_timeout = '${timeout}'`)

      const checkedRows = (await sql.query("select public.check_agent_import($1::jsonb) as v", [JSON.stringify(rows)])).rows[0].v as {
        sheet_row: number
        verdict: unknown
      }[]
      const expected = rows.map((row, i) => ({ ...row, expected: checkedRows[i].verdict }))
      const started = performance.now()
      const answer = (await sql.query("select public.confirm_agent_import('timing.csv', 1000, $1::jsonb) as v", [JSON.stringify(expected)])).rows[0].v
      const ms = Math.round(performance.now() - started)
      return { answer, ms, timeout }
    })

    // Printed for the PR's timing report; vitest hides console output here.
    process.stdout.write(`confirm_agent_import, 1,000 rows with emails: ${timing.ms} ms (statement timeout ${timing.timeout})\n`)
    expect(timing.answer).toMatchObject({ outcome: "imported", created: 1000, emails_added: 0, skipped: 0 })
    expect(timing.timeout).toMatch(/^\d+s$/)
    expect(timing.ms).toBeLessThan(parseInt(timing.timeout, 10) * 1000)
  }, 60_000)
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
