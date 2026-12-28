import { beforeEach, describe, expect, it, vi } from "vitest"

const staffUser = vi.hoisted(() => vi.fn())
const recorded = vi.hoisted(() => vi.fn())
const listed = vi.hoisted(() => vi.fn())
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: staffUser }))
vi.mock("@/lib/services/staff-auth", () => ({ getStaffUser: async () => ({ ok: true, data: await staffUser() }) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: recorded }))
vi.mock("@/lib/services/promo-codes", () => ({ listPromoCodes: listed }))

import { codeMatches, PROMO_COLUMNS, PROMO_TABLE, promoCodesHref, promoRows, type PromoColumnKey } from "@/app/staff/promo-codes/board"
import { POST } from "@/app/staff/promo-codes/export/route"
import { printPromoCodes } from "@/app/staff/promo-codes/file-actions"
import { isPromoCode } from "@/lib/discount-code-rules"
import { searchTerms } from "@/lib/list-board"
import type { PromoCode } from "@/lib/services/promo-codes"
import { scopeRows, tableSheet } from "@/lib/table-out"
import { filtersOnWords, parseTableState } from "@/lib/table-page"

// The Promo codes table (#817): its search, filters, order, files and record.

const promo = (code: string, change: Partial<PromoCode> = {}): PromoCode => ({
  id: `00000000-0000-4000-8000-${code.replace(/\D/g, "").padStart(12, "0")}`,
  code,
  name: `SAMPLE ${code}`,
  note: null,
  amount: 10_000,
  endsOn: null,
  state: "active",
  effectiveState: "active",
  studentCount: 0,
  unpaidCount: 0,
  createdAt: "2026-12-01T08:00:00+00:00",
  updatedAt: "2026-12-01T08:00:00+00:00",
  ...change,
})

// As the database lists them: Active first, then the newest.
const CODES = [
  promo("INSTA26", { name: "Instagram advert", note: "Posted in June", amount: 25_000, endsOn: "2027-01-31", studentCount: 12 }),
  promo("ABC-101", { name: "Parents association" }),
  promo("OPEN-3", { name: "Open day", amount: 50_000, endsOn: "2026-11-30", effectiveState: "expired", studentCount: 3 }),
  promo("OLD-4", { name: "Old campaign", state: "ended", effectiveState: "ended" }),
]
const ROWS = promoRows(CODES)
const all = PROMO_COLUMNS.map((column) => column.key)
const state = (query: string) => parseTableState(PROMO_TABLE, new URLSearchParams(query))
const found = (query: string) => scopeRows(PROMO_TABLE, "current_view", ROWS, state(query)).map((row) => row.code)

describe("the Promo codes list", () => {
  it.each([
    ["the database's own order", "", ["INSTA26", "ABC-101", "OPEN-3", "OLD-4"]],
    ["a code typed without its hyphen", "q=abc101", ["ABC-101"]],
    ["the start of a word of the name", "q=adv", ["INSTA26"]],
    ["not the note", "q=june", []],
    ["the amount off", "discount=20000..50000", ["INSTA26", "OPEN-3"]],
    ["the fee after it", "fee=0..25000", ["INSTA26", "OPEN-3"]],
    ["the last day, never a code without one", "last_day=..2026-12-31", ["OPEN-3"]],
    ["two states", "status=expired,ended", ["OPEN-3", "OLD-4"]],
    ["the students, most first", "sort=students&dir=desc", ["INSTA26", "OPEN-3", "ABC-101", "OLD-4"]],
    ["the last day, those without one last", "sort=last_day&dir=asc", ["OPEN-3", "INSTA26", "ABC-101", "OLD-4"]],
  ])("finds and orders by %s", (_, query, codes) => {
    expect(found(query)).toEqual(codes)
  })

  const search = (code: string, typed: string) => {
    const rows = promoRows([promo(code, { name: "Summer campaign" }), promo("OTHER-9", { name: "Winter campaign" })])
    return scopeRows(PROMO_TABLE, "current_view", rows, state(new URLSearchParams({ q: typed }).toString())).map((row) => row.code)
  }

  it.each(["SAVE,20", "save,20", "SAVE,", "save20", "SAVE, 20", "summer"])("finds the code SAVE,20 by %s", (typed) => {
    expect(search("SAVE,20", typed)).toEqual(["SAVE,20"])
  })

  it("finds a code typed with spaces, which it is saved without, and marks it", () => {
    expect(search("PTA2027", "PTA 2027")).toEqual(["PTA2027"])
    expect(codeMatches("PTA2027", searchTerms("PTA 2027"))).toBe(true)
    expect(codeMatches("SAVE,20", searchTerms("SAVE,20"))).toBe(true)
    expect(search("SAVE,20", "SAVE,21")).toEqual([])
  })

  it("finds a code by its exact text, whichever character it holds", () => {
    // Every printable character a code may hold (isPromoCode).
    const marks = Array.from({ length: 94 }, (_, at) => String.fromCharCode(33 + at)).filter((mark) => mark === mark.toUpperCase())
    const codes = marks.map((mark) => `SA${mark}V${mark}20`)
    expect(codes.filter((code) => !isPromoCode(code))).toEqual([])
    expect(codes.filter((code) => search(code, code).join() !== code)).toEqual([])
  })

  it("says what is on in words", () => {
    const { filters, own, q } = state("status=paused,expired&discount=10000..25000")
    expect(filtersOnWords(PROMO_TABLE, all, ROWS, { filters, own }, searchTerms(q))).toEqual(
      expect.arrayContaining(["Paused, Expired", "Interview discount TZS 10,000 to TZS 25,000"]),
    )
  })

  it("keeps the list and the open code in the address, in the form the top bar's search links to", () => {
    const open = CODES[0].id
    expect(state(`open=${open}`).open).toBe(open)
    expect(promoCodesHref({ ...state("status=active&q=insta"), open })).toBe(`/staff/promo-codes?q=insta&status=active&open=${open}`)
  })
})

describe("taking Promo codes out", () => {
  const manager = { id: "s1", name: "Test Manager", permissions: ["leads.view"] }
  const ask = (scope: string, columns: readonly PromoColumnKey[] = all, list = "") => ({ year: "", scope, list, columns })
  const post = (scope: string, columns?: readonly PromoColumnKey[], list?: string) => {
    const asked = ask(scope, columns, list)
    return POST(new Request("https://staff.example/x", { method: "POST", body: new URLSearchParams([["year", ""], ["scope", scope], ["output", "csv"], ["list", asked.list], ...asked.columns.map((key) => ["col", key])]) }) as never)
  }

  beforeEach(() => {
    recorded.mockReset().mockResolvedValue({ ok: true, data: null })
    listed.mockReset().mockResolvedValue({ ok: true, data: CODES })
    staffUser.mockReset().mockResolvedValue(manager)
  })

  it("holds one value a cell: amounts as numbers, days as dates, nothing for none", () => {
    expect(tableSheet(PROMO_TABLE, { scope: "full", year: null, state: state(""), columns: all }, ROWS)).toMatchObject({
      name: "Promo codes",
      columns: ["Code", "Name", "Note", "Interview discount", "Fee after discount", "Last day", "Status", "Students"],
    })
    expect(tableSheet(PROMO_TABLE, { scope: "full", year: null, state: state(""), columns: all }, ROWS).rows.slice(0, 2)).toEqual([
      ["INSTA26", "Instagram advert", "Posted in June", 25_000, 25_000, "31 Jan 2027", "Active", 12],
      ["ABC-101", "Parents association", null, 10_000, 40_000, null, "Active", 0],
    ])
  })

  it("exports the list as asked, and records it without a year", async () => {
    const answer = await post("current_view", ["code", "discount"], "status=expired")
    expect(answer.status).toBe(200)
    expect(answer.headers.get("Content-Disposition")).toBe('attachment; filename="promo-codes.csv"')
    expect((await answer.text()).replace("\uFEFF", "").trim().split(/\r?\n/)).toEqual(["Code,Interview discount", "OPEN-3,50000"])
    expect(recorded).toHaveBeenCalledWith(expect.anything(), { kind: "promo_codes", columns: ["code", "discount"], rowCount: 1, output: "csv", enrollmentYear: null, scope: "current_view" })
  })

  it("prints amounts in shillings and says when there is no last day", async () => {
    const answer = await printPromoCodes(ask("current_view", ["code", "note", "fee", "last_day"], "q=abc"))
    expect(answer).toMatchObject({ ok: true, count: 1, table: { school: "Al-Rahmah Schools", title: "Promo codes", rows: [["ABC-101", "–", "TZS 40,000", "No end date"]] } })
    expect(recorded).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "promo_codes", output: "print" }))
  })

  it("takes nothing out for staff who can't open the page, or when it can't be recorded", async () => {
    staffUser.mockResolvedValue({ ...manager, permissions: [] })
    expect((await post("full")).status).toBe(403)
    expect(await printPromoCodes(ask("full"))).toEqual({ ok: false, message: "Your role can’t see Promo codes." })
    expect(recorded).not.toHaveBeenCalled()
    staffUser.mockResolvedValue(manager)
    recorded.mockResolvedValue({ ok: false, error: "unavailable" })
    expect((await post("full")).status).toBe(503)
  })
})
