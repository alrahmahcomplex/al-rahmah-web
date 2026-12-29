import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test, vi } from "vitest"

const session = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }))

import { readPromoSaveCheck, savePromoTable } from "@/app/staff/promo-codes/edit-actions"
import { savePromoCells, type PromoCellChange, type PromoCellOutcome } from "@/lib/services/promo-cells"
import { createPromoCode, setPromoCodeState, updatePromoCode } from "@/lib/services/promo-codes"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { expectedFee, freshCode, leadWithCode, lockedAmount, payInterview } from "../support/discount-codes"

// Saving the Promo codes table's cells (#823) against local Supabase:
// save_promo_cells, and the page's own Server Actions over it. Every code and
// lead is the test's own.

const LATER = "2099-01-31"
const LATER_STILL = "2099-06-30"
const REASON = "A sample reason"
const SAVED = { outcome: "saved" }
const refused = (error: string) => ({ outcome: "refused", code: "promo", error })

let editor: SupabaseClient
let editorName: string

beforeAll(async () => {
  const staff = await createThrowawayStaff(["leads.view", "discount_codes.manage"])
  editor = await signedIn(staff)
  editorName = staff.name
})

async function promo(change: { amount?: number; endsOn?: string | null; note?: string | null } = {}) {
  const made = await createPromoCode(editor, { name: "Sample campaign", code: freshCode("P"), amount: 10_000, endsOn: null, note: null, ...change })
  if (!made.ok) throw new Error(`could not make a code: ${made.error}`)
  return made.data
}

const stored = (id: string) =>
  asSystem(async (sql) => (await sql.query("select name, note, amount, ends_on::text, state from public.promo_codes where id = $1", [id])).rows[0] as Record<string, unknown>)
const AS_MADE = { name: "Sample campaign", note: null, amount: 10_000, ends_on: null, state: "active" }

async function save(id: string, changes: PromoCellChange[], reason: string | null = null) {
  const saved = await savePromoCells(editor, id, changes, reason)
  if (!saved.ok) throw new Error(`save failed: ${saved.error}`)
  return Object.fromEntries(saved.data.map(({ field, ...rest }: PromoCellOutcome) => [field, rest]))
}
const fee = (lead: string) => inRolledBackTransaction((sql) => expectedFee(sql, lead))

describe("saving a Promo code's changed cells", () => {
  test("saves all four, moves the unpaid fees and leaves a Paid one, with the history the sheet's save writes", async () => {
    const [one, other] = [await promo(), await promo()]
    const [unpaid, paid] = [await leadWithCode(one.code), await leadWithCode(one.code)]
    await leadWithCode(other.code)
    await payInterview(paid)
    expect(
      await save(
        one.id,
        [
          { field: "name", from: "Sample campaign", to: " Open   day " },
          { field: "note", from: null, to: "Posted in June" },
          { field: "amount", from: 10_000, to: 20_000 },
          { field: "ends_on", from: null, to: LATER },
        ],
        REASON,
      ),
    ).toEqual({ name: SAVED, note: SAVED, amount: SAVED, ends_on: SAVED })
    expect(await stored(one.id)).toEqual({ name: "Open day", note: "Posted in June", amount: 20_000, ends_on: LATER, state: "active" })
    expect([await fee(unpaid), await lockedAmount(paid)]).toEqual([30_000, 40_000])

    // The same edit on another code, through the sheet's save.
    expect(await updatePromoCode(editor, other.id, { name: "Open day", note: "Posted in June", amount: 20_000, endsOn: LATER, reason: REASON })).toEqual({ ok: true, data: { feeChangeCount: 1 } })
    const history = (id: string) =>
      asSystem(async (sql) => {
        const audit = await sql.query(
          `select a.table_name, a.action, a.scope, a.actor_kind, a.actor_staff_id,
                  a.old_values - array['id', 'updated_at', 'promo_code_id', 'lead_ids', 'sequence'] as old_values,
                  a.new_values - array['id', 'updated_at', 'promo_code_id', 'lead_ids', 'sequence', 'changed_at'] as new_values
           from public.audit_log a
           where (a.row_id = $1 and a.action = 'update')
              or a.row_id in (select d.id from public.discount_amount_changes d where d.promo_code_id = $1 and d.kind <> 'promo_created')
           order by a.table_name, a.new_values ->> 'kind'`,
          [id],
        )
        const amounts = await sql.query(
          "select kind, old_value, new_value, reason, changed_by, student_count from public.discount_amount_changes where promo_code_id = $1 and kind <> 'promo_created' order by sequence",
          [id],
        )
        return { audit: audit.rows, amounts: amounts.rows }
      })
    const written = await history(one.id)
    expect(written).toEqual(await history(other.id))
    expect(written.audit.filter((entry) => entry.table_name === "promo_codes")).toHaveLength(1)
    expect(written.amounts).toMatchObject([
      { kind: "promo_amount", old_value: "10000", new_value: "20000", reason: REASON, student_count: 1 },
      { kind: "promo_ends", old_value: null, new_value: LATER, reason: REASON, student_count: 0 },
    ])
  })

  test("refuses each cell by the sheet's limits, and saves the rest", async () => {
    const one = await promo({ note: "Posted in June" })
    const amount = (to: number | null) => ({ field: "amount" as const, from: 10_000, to })
    for (const to of [50_001, -1, 12.5, 1e12, null]) expect(await save(one.id, [amount(to)], REASON)).toEqual({ amount: refused("invalid-amount") })
    for (const to of ["2020-01-01", "2099-02-31", "tomorrow"]) expect(await save(one.id, [{ field: "ends_on", from: null, to }], REASON)).toEqual({ ends_on: refused("invalid-ends-on") })
    for (const to of [null, "  ", "x".repeat(81)]) expect(await save(one.id, [{ field: "name", from: "Sample campaign", to }])).toEqual({ name: refused("invalid-name") })
    expect(
      await save(
        one.id,
        [amount(60_000), { field: "note", from: "Posted in June", to: "x".repeat(201) }, { field: "ends_on", from: null, to: LATER }, { field: "name", from: "Sample campaign", to: "Open day" }],
        REASON,
      ),
    ).toEqual({ amount: refused("invalid-amount"), note: refused("invalid-note"), ends_on: SAVED, name: SAVED })
    // A note may be emptied.
    expect(await save(one.id, [{ field: "note", from: "Posted in June", to: null }])).toEqual({ note: SAVED })
    expect(await stored(one.id)).toEqual({ ...AS_MADE, name: "Open day", ends_on: LATER })
  })

  test("a new amount and a new last day need a reason; a name and a note save without one", async () => {
    const one = await promo()
    const changes: PromoCellChange[] = [
      { field: "name", from: "Sample campaign", to: "Open day" },
      { field: "amount", from: 10_000, to: 20_000 },
      { field: "note", from: null, to: "Posted in June" },
      { field: "ends_on", from: null, to: LATER },
    ]
    expect(await save(one.id, changes)).toEqual({ name: SAVED, note: SAVED, amount: refused("invalid-reason"), ends_on: refused("invalid-reason") })
    for (const reason of ["  ", "x".repeat(501)]) expect(await save(one.id, [changes[1]], reason)).toEqual({ amount: refused("invalid-reason") })
    expect(await stored(one.id)).toEqual({ ...AS_MADE, name: "Open day", note: "Posted in June" })
    // Neither is a discount change, so the code's history has only its making.
    const kinds = await asSystem(async (sql) => (await sql.query("select kind from public.discount_amount_changes where promo_code_id = $1", [one.id])).rows)
    expect(kinds).toEqual([{ kind: "promo_created" }])
  })

  test("a cell a colleague changed first is never written over, and another field they changed stays theirs", async () => {
    const one = await promo()
    const colleague = await signedIn(await createThrowawayStaff(["leads.view", "discount_codes.manage"]))
    // The screen showed the code as made; since then its amount, last day and note changed.
    expect((await updatePromoCode(editor, one.id, { name: "Sample campaign", note: "Theirs", amount: 15_000, endsOn: LATER, reason: REASON })).ok).toBe(true)
    session.client = colleague
    const by = { staffName: editorName, changedAt: expect.any(String) }
    expect(
      await savePromoTable(
        [
          {
            promoId: one.id,
            changes: [
              { field: "amount", from: 10_000, to: 20_000 },
              { field: "ends_on", from: null, to: LATER_STILL },
              { field: "name", from: "Sample campaign", to: "Open day" },
            ],
          },
        ],
        REASON,
      ),
    ).toEqual({
      ok: true,
      rows: [
        {
          promoId: one.id,
          status: "done",
          cells: [
            { field: "amount", outcome: "refused", code: "stale", now: 15_000, changedBy: by },
            { field: "ends_on", outcome: "refused", code: "stale", now: LATER, changedBy: by },
            { field: "name", outcome: "saved" },
          ],
        },
      ],
    })
    expect(await stored(one.id)).toEqual({ name: "Open day", note: "Theirs", amount: 15_000, ends_on: LATER, state: "active" })
    // The value the colleague gave it is no conflict, and needs no reason: nothing is written.
    expect(await save(one.id, [{ field: "amount", from: 10_000, to: 15_000 }])).toEqual({ amount: SAVED })
  })

  test("an Ended code is locked whole; a Paused one saves and moves no fee; an Expired one with a later last day gives its amount again", async () => {
    const [ended, paused, expired] = [await promo(), await promo(), await promo()]
    const [pausedLead, expiredLead] = [await leadWithCode(paused.code), await leadWithCode(expired.code)]
    expect((await setPromoCodeState(editor, ended.id, "ended", REASON)).ok).toBe(true)
    const locked = { outcome: "refused", code: "ended" }
    expect(await save(ended.id, [{ field: "name", from: "Sample campaign", to: "Open day" }, { field: "amount", from: 10_000, to: 20_000 }], REASON)).toEqual({ name: locked, amount: locked })
    expect(await stored(ended.id)).toEqual({ ...AS_MADE, state: "ended" })

    expect((await setPromoCodeState(editor, paused.id, "paused", REASON)).ok).toBe(true)
    expect(await save(paused.id, [{ field: "amount", from: 10_000, to: 20_000 }], REASON)).toEqual({ amount: SAVED })
    expect(await fee(pausedLead)).toBe(50_000)

    await asSystem((sql) => sql.query("update public.promo_codes set ends_on = '2026-01-31', name = 'Sample  campaign' where id = $1", [expired.id]))
    expect(await fee(expiredLead)).toBe(50_000)
    // Its other cells save, though today's rules would refuse the last day it holds, or clean its name's spaces.
    expect(await save(expired.id, [{ field: "name", from: "Sample campaign", to: "Open day" }])).toEqual({ name: SAVED })
    expect(await save(expired.id, [{ field: "ends_on", from: "2026-01-31", to: LATER }], REASON)).toEqual({ ends_on: SAVED })
    expect(await fee(expiredLead)).toBe(40_000)
  })
})

describe("the page's save", () => {
  test("refuses staff without discount_codes.manage, in the action and in the database, and a code that is gone alone", async () => {
    const one = await promo()
    const change: PromoCellChange = { field: "name", from: "Sample campaign", to: "Open day" }
    const viewer = await signedIn(await createThrowawayStaff(["leads.view"]))
    session.client = viewer
    expect(await savePromoTable([{ promoId: one.id, changes: [change] }], null)).toEqual({ ok: false, reason: "forbidden" })
    expect(await savePromoCells(viewer, one.id, [change], null)).toEqual({ ok: false, error: "forbidden" })
    expect(await readPromoSaveCheck([{ promoId: one.id, amount: 20_000 }])).toEqual([])
    expect(await stored(one.id)).toEqual(AS_MADE)

    session.client = editor
    const gone = "00000000-0000-4000-8000-00000000dead"
    expect(await savePromoTable([{ promoId: gone, changes: [change] }, { promoId: one.id, changes: [change] }], null)).toEqual({
      ok: true,
      rows: [
        { promoId: gone, status: "refused", reason: "not_found" },
        { promoId: one.id, status: "done", cells: [{ field: "name", outcome: "saved" }] },
      ],
    })
  })

  test("the Save check counts the unpaid fees a new amount and last day move", async () => {
    const one = await promo()
    await leadWithCode(one.code)
    session.client = editor
    expect(await readPromoSaveCheck([{ promoId: one.id, amount: 20_000, endsOn: LATER }])).toEqual([[one.id, 1]])
    // A last day still to come moves no fee.
    expect(await readPromoSaveCheck([{ promoId: one.id, endsOn: LATER }])).toEqual([[one.id, 0]])
  })
})
