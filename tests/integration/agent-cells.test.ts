import { randomInt } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test, vi } from "vitest"

const session = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }))

import type { AgentSaveRow } from "@/app/staff/agents/cells"
import { readAgentSaveCheck, saveAgentTable } from "@/app/staff/agents/edit-actions"
import { agentCodePrefix } from "@/lib/agent-registration"
import { saveAgentCells, type AgentCellChange, type AgentCellOutcome } from "@/lib/services/agent-cells"
import { editAgent } from "@/lib/services/agent-edit"
import { setAgentDiscount } from "@/lib/services/discount-codes"
import { changeAgentStatus, createAgent, recreateAgent } from "@/lib/services/marketing-agents"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { actAs, freshCode, leadWithCode } from "../support/discount-codes"
import { MANAGER } from "../support/fixtures"

// Saving the Marketing Agents table's cells (#822) against local Supabase:
// save_agent_cells, and the page's own Server Action over it. Every agent,
// lead and Promo code is the test's own. A login's mobile move is in
// serial/agent-edit-login-phone.

const letters = (count: number) => Array.from({ length: count }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
const mobile = () => `+2557${String(randomInt(10_000_000, 100_000_000))}`
const freeCode = () => `${letters(3)}-${randomInt(100, 1000)}`

type Agent = { id: string; name: string; phone: string; code: string }

let editor: SupabaseClient
let editorName: string
let standard: number

beforeAll(async () => {
  const staff = await createThrowawayStaff(["leads.view", "agents.approve", "discount_codes.manage"])
  editor = await signedIn(staff)
  editorName = staff.name
  standard = await asSystem(async (sql) => (await sql.query("select public.standard_interview_discount() as amount")).rows[0].amount)
})

async function agent(): Promise<Agent> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const name = `${letters(5)} ${letters(5)} ${letters(6)}`
    const phone = mobile()
    const made = await createAgent(await signedIn(MANAGER), { fullName: name, phone, whatsapp: "", email: "", code: `${agentCodePrefix(name)}-${randomInt(100, 1000)}` })
    if (made.ok && made.data.kind === "created") return { id: made.data.agent.id, name, phone, code: made.data.agent.code }
  }
  throw new Error("could not make an agent")
}

const stored = (id: string) =>
  asSystem(async (sql) => (await sql.query("select full_name, phone, code, interview_discount from public.marketing_agents where id = $1", [id])).rows[0] as { full_name: string; phone: string; code: string; interview_discount: number | null })
const asStored = (one: Agent, change: object = {}) => ({ full_name: one.name, phone: one.phone, code: one.code, interview_discount: null, ...change })

async function save(id: string, changes: AgentCellChange[], reason: string | null = null, client = editor) {
  const saved = await saveAgentCells(client, id, changes, reason)
  if (!saved.ok) throw new Error(`save failed: ${saved.error}`)
  return Object.fromEntries(saved.data.map(({ field, ...rest }: AgentCellOutcome) => [field, rest]))
}
const SAVED = { outcome: "saved" }
const refusedBy = (error: object) => ({ outcome: "refused", code: "edit", error })
const PARTNER = { outcome: "refused", code: "partner_refused" }

describe("saving an agent's changed cells", () => {
  test("saves all four, the name in capitals, with the history Edit agent and the discount sheet write", async () => {
    const [one, other] = [await agent(), await agent()]
    const names = [`${letters(5)} BADO`, `${letters(5)} BADO`]
    const [phoneOne, phoneOther, codeOne, codeOther] = [mobile(), mobile(), freeCode(), freeCode()]
    expect(
      await save(
        one.id,
        [
          { field: "full_name", from: one.name, to: names[0].toLowerCase() },
          { field: "phone", from: one.phone, to: `0${phoneOne.slice(4)}` },
          { field: "code", from: one.code, to: codeOne },
          { field: "discount", from: standard, to: 7000 },
        ],
        "A sample reason",
      ),
    ).toEqual({ full_name: SAVED, phone: SAVED, code: SAVED, discount: SAVED })
    expect(await stored(one.id)).toEqual({ full_name: names[0], phone: phoneOne, code: codeOne, interview_discount: 7000 })

    // The same edits on another agent, through today's two saves.
    expect((await editAgent(editor, other.id, { fullName: names[1], phone: phoneOther, whatsapp: "", email: "", code: codeOther })).ok).toBe(true)
    expect((await setAgentDiscount(editor, other.id, 7000, "A sample reason")).ok).toBe(true)
    const history = (id: string) =>
      asSystem(async (sql) => {
        const audit = await sql.query(
          `select a.table_name, a.action, a.scope, a.actor_kind, a.actor_staff_id,
                  (select array_agg(k order by k) from jsonb_object_keys(a.new_values) k) as fields
           from public.audit_log a
           where (a.row_id = $1 and a.action = 'update')
              or a.row_id in (select d.id from public.discount_amount_changes d where d.agent_id = $1)
           order by a.table_name, fields`,
          [id],
        )
        const amounts = await sql.query("select kind, old_value, new_value, reason, changed_by, student_count from public.discount_amount_changes where agent_id = $1", [id])
        return { audit: audit.rows, amounts: amounts.rows }
      })
    const written = await history(one.id)
    expect(written).toEqual(await history(other.id))
    expect(written.audit.length).toBeGreaterThanOrEqual(5)
    expect(written.amounts).toMatchObject([{ kind: "agent", new_value: "7000", reason: "A sample reason" }])
  })

  test("refuses each cell with Edit agent's own refusal, and saves the rest", async () => {
    const [one, other, carried] = [await agent(), await agent(), await agent()]
    const promo = freshCode("P")
    expect((await editor.rpc("create_promo_code", { name: "Cells promo", code: promo, amount: 5000, ends_on: null, note: null })).error).toBeNull()

    // A mobile another agent holds, beside a name that saves.
    const name = `${one.name} II`
    expect(await save(one.id, [{ field: "phone", from: one.phone, to: other.phone }, { field: "full_name", from: one.name, to: name }])).toEqual({
      phone: refusedBy({ kind: "phone-taken", phone: other.phone, holder: { fullName: other.name, code: other.code } }),
      full_name: SAVED,
    })
    expect(await save(one.id, [{ field: "phone", from: one.phone, to: "07120" }])).toEqual({ phone: refusedBy({ kind: "invalid", field: "phone" }) })
    expect(await save(one.id, [{ field: "phone", from: one.phone, to: null }])).toEqual({ phone: refusedBy({ kind: "invalid", field: "phone" }) })

    // Agent and Code save together or not at all.
    expect(await save(one.id, [{ field: "full_name", from: name, to: "HAUJABADILIKA" }, { field: "code", from: one.code, to: other.code }])).toEqual({
      full_name: PARTNER,
      code: refusedBy({ kind: "code-taken", code: other.code, holder: other.name }),
    })
    expect(await save(one.id, [{ field: "full_name", from: name, to: "X" }, { field: "code", from: one.code, to: freeCode() }])).toEqual({
      full_name: refusedBy({ kind: "invalid", field: "full_name" }),
      code: PARTNER,
    })
    for (const to of ["AB", null, promo]) expect(await save(one.id, [{ field: "code", from: one.code, to }])).toEqual({ code: refusedBy({ kind: "invalid", field: "code" }) })
    expect(await stored(one.id)).toEqual(asStored(one, { full_name: name }))

    // A code applicants carry stays; the name still saves alone.
    await leadWithCode(carried.code)
    expect(await save(carried.id, [{ field: "code", from: carried.code, to: freeCode() }])).toEqual({ code: refusedBy({ kind: "code-carried", students: 1 }) })
    expect(await save(carried.id, [{ field: "full_name", from: carried.name, to: `${carried.name} II` }])).toEqual({ full_name: SAVED })

    // A code once given up is never given again.
    expect(await save(other.id, [{ field: "code", from: other.code, to: freeCode() }])).toEqual({ code: SAVED })
    expect(await save(one.id, [{ field: "code", from: one.code, to: other.code }])).toEqual({ code: refusedBy({ kind: "retired-code" }) })
  })

  test("a retired agent is locked, and a recreated one keeps the code its old record holds", async () => {
    const one = await agent()
    const again = await recreateAgent(await signedIn(MANAGER), one.id, { fullName: one.name, phone: one.phone, whatsapp: "", email: "" }, "A sample reason")
    if (!again.ok) throw new Error(`could not recreate: ${again.error.kind}`)
    const current = await asSystem(async (sql) => (await sql.query("select id from public.marketing_agents where code = $1 and retired_at is null", [again.data.agent.code])).rows[0].id as string)
    const retired = { outcome: "refused", code: "retired" }
    const old = await stored(one.id)
    expect(
      await save(one.id, [{ field: "full_name", from: old.full_name, to: "MPYA JINA" }, { field: "phone", from: old.phone, to: mobile() }, { field: "discount", from: standard, to: 1000 }], "A sample reason"),
    ).toEqual({ full_name: retired, phone: retired, discount: retired })
    expect(await save(current, [{ field: "code", from: again.data.agent.code, to: freeCode() }])).toEqual({ code: refusedBy({ kind: "code-recreated" }) })

    const gone = await agent()
    expect((await changeAgentStatus(await signedIn(MANAGER), gone.id, "retire", "A sample reason")).ok).toBe(true)
    expect(await save(gone.id, [{ field: "code", from: gone.code, to: freeCode() }])).toEqual({ code: retired })
  })

  test("an agent with an older code, not shaped ABC-123, saves a name or a mobile alone and keeps the code", async () => {
    const one = await agent()
    const code = `OLD${randomInt(10_000, 100_000)}`
    await asSystem(async (sql) => {
      // Such codes are from before the shape was a rule, which the triggers hold today.
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.marketing_agents set code = $2 where id = $1", [one.id, code])
    })
    const [name, phone] = [`${one.name} II`, mobile()]
    expect(await save(one.id, [{ field: "full_name", from: one.name, to: name }])).toEqual({ full_name: SAVED })
    expect(await save(one.id, [{ field: "phone", from: one.phone, to: phone }])).toEqual({ phone: SAVED })
    expect(await stored(one.id)).toEqual(asStored(one, { full_name: name, phone, code }))
  })

  test("a discount needs a reason and a whole amount from 0 to 50,000", async () => {
    const one = await agent()
    const amount = (to: number | null, reason: string | null) => save(one.id, [{ field: "discount", from: standard, to }], reason)
    const refused = (error: string) => ({ discount: { outcome: "refused", code: "discount", error } })
    for (const reason of [null, "  ", "x".repeat(501)]) expect(await amount(7000, reason)).toEqual(refused("invalid-reason"))
    for (const to of [50_001, -1, 12.5, 1e12, null]) expect(await amount(to, "A sample reason")).toEqual(refused("invalid-amount"))
    // A refused amount leaves the other cells saved.
    expect(await save(one.id, [{ field: "discount", from: standard, to: 7000 }, { field: "full_name", from: one.name, to: `${one.name} II` }])).toEqual({ ...refused("invalid-reason"), full_name: SAVED })
    expect(await stored(one.id)).toEqual(asStored(one, { full_name: `${one.name} II` }))
  })

  test("a cell a colleague changed first is never written over, and says who changed it and what it says now", async () => {
    const one = await agent()
    expect(await save(one.id, [{ field: "full_name", from: one.name, to: "JINA LA PILI" }])).toEqual({ full_name: SAVED })
    expect(await save(one.id, [{ field: "discount", from: standard, to: 9000 }], "A sample reason")).toEqual({ discount: SAVED })
    const by = { staffName: editorName, changedAt: expect.any(String) }
    const phone = mobile()
    // The stale name takes its partner with it; the mobile, nobody else's, saves.
    expect(
      await save(
        one.id,
        [
          { field: "full_name", from: one.name, to: "JINA LA TATU" },
          { field: "code", from: one.code, to: freeCode() },
          { field: "discount", from: standard, to: 8000 },
          { field: "phone", from: one.phone, to: phone },
        ],
        "A sample reason",
      ),
    ).toEqual({
      full_name: { outcome: "refused", code: "stale", now: "JINA LA PILI", changedBy: by },
      code: PARTNER,
      discount: { outcome: "refused", code: "stale", now: 9000, changedBy: by },
      phone: SAVED,
    })
    // The same value a colleague gave it is no conflict.
    expect(await save(one.id, [{ field: "discount", from: standard, to: 9000 }], "A sample reason")).toEqual({ discount: SAVED })
    expect(await stored(one.id)).toEqual(asStored(one, { full_name: "JINA LA PILI", phone, interview_discount: 9000 }))
  })
  test("a standard amount changed meanwhile is a colleague's change too", async () => {
    const one = await agent()
    // Rolled back: the standard is every agent's.
    const cells = await inRolledBackTransaction(async (sql) => {
      await actAs(sql, MANAGER.id)
      await sql.query("select public.set_standard_interview_discount($1, 'A sample reason')", [standard + 1000])
      const { rows } = await sql.query("select public.save_agent_cells($1, $2::jsonb, 'A sample reason') as answer", [one.id, JSON.stringify([{ field: "discount", from: standard, to: 7000 }])])
      return rows[0].answer.cells
    })
    expect(cells).toEqual([{ field: "discount", outcome: "refused", code: "stale", now: standard + 1000, changed: { changed_at: expect.any(String), staff_name: MANAGER.name } }])
  })
})

describe("the page's save", () => {
  const as = async (...permissions: Parameters<typeof createThrowawayStaff>[0]) => {
    session.client = await signedIn(await createThrowawayStaff(permissions))
  }
  const changesFor = (one: Agent): AgentSaveRow => ({
    agentId: one.id,
    changes: [
      { field: "full_name", from: one.name, to: `${one.name} II` },
      { field: "discount", from: standard, to: 7000 },
    ],
  })
  const NOT_PERMITTED = { outcome: "refused", code: "not_permitted" }

  test("each right changes its own cells: agents.approve all but Discount, discount_codes.manage Discount alone, and neither nothing", async () => {
    const one = await agent()
    await as("leads.view", "agents.approve")
    expect(await saveAgentTable([changesFor(one)], "A sample reason")).toMatchObject({ ok: true, rows: [{ status: "done", cells: [{ field: "full_name", ...SAVED }, { field: "discount", ...NOT_PERMITTED }] }] })
    expect(await stored(one.id)).toEqual(asStored(one, { full_name: `${one.name} II` }))

    const two = await agent()
    await as("leads.view", "discount_codes.manage")
    expect(await saveAgentTable([changesFor(two)], "A sample reason")).toMatchObject({ ok: true, rows: [{ status: "done", cells: [{ field: "full_name", ...NOT_PERMITTED }, { field: "discount", ...SAVED }] }] })
    expect(await stored(two.id)).toEqual(asStored(two, { interview_discount: 7000 }))
    expect(await readAgentSaveCheck({ mobiles: [two.id], discounts: [] })).toEqual({ movesSignIn: null, fees: [] })

    const three = await agent()
    const viewer = await createThrowawayStaff(["leads.view"])
    session.client = await signedIn(viewer)
    expect(await saveAgentTable([changesFor(three)], "A sample reason")).toEqual({ ok: false, reason: "forbidden" })
    expect(await saveAgentCells(await signedIn(viewer), three.id, changesFor(three).changes, "A sample reason")).toEqual({ ok: false, error: "forbidden" })
    expect(await stored(three.id)).toEqual(asStored(three))
  })

  test("two agents given the same code, or the same mobile: the first saves, the second's cell is refused, and the rest of the save goes on", async () => {
    const [one, two, three] = [await agent(), await agent(), await agent()]
    session.client = editor
    const code = freeCode()
    const giving = (each: Agent): AgentSaveRow => ({ agentId: each.id, changes: [{ field: "code", from: each.code, to: code }] })
    const answer = await saveAgentTable([giving(one), giving(two), { agentId: three.id, changes: [{ field: "phone", from: three.phone, to: mobile() }] }], null)
    expect(answer).toMatchObject({
      ok: true,
      rows: [
        { agentId: one.id, status: "done", cells: [SAVED] },
        { agentId: two.id, status: "done", cells: [refusedBy({ kind: "code-taken", code, holder: one.name })] },
        { agentId: three.id, status: "done", cells: [SAVED] },
      ],
    })

    const phone = mobile()
    const calling = (each: Agent): AgentSaveRow => ({ agentId: each.id, changes: [{ field: "phone", from: each.phone, to: phone }] })
    expect(await saveAgentTable([calling(one), calling(two)], null)).toMatchObject({
      ok: true,
      rows: [
        { agentId: one.id, status: "done", cells: [SAVED] },
        { agentId: two.id, status: "done", cells: [refusedBy({ kind: "phone-taken", phone, holder: { fullName: one.name, code } })] },
      ],
    })
  })

  test("the Save check counts the unpaid fees a new discount changes", async () => {
    const one = await agent()
    await leadWithCode(one.code)
    session.client = editor
    expect(await readAgentSaveCheck({ mobiles: [one.id], discounts: [{ agentId: one.id, amount: standard + 1000 }] })).toEqual({ movesSignIn: [], fees: [[one.id, 1]] })
  })
})
