import { describe, expect, it } from "vitest"

import type { AgentRow } from "@/app/staff/agents/board"
import { afterEdit, blockedWhy, changeNote, changesOf, checkCell, parseCode, parseDiscount, parseMobile, tableAnswers } from "@/app/staff/agents/cells"
import type { CellValue } from "@/lib/table-board"

// The Marketing Agents table's edit rules and words (#822).

const row = (change: Partial<AgentRow> = {}): AgentRow => ({
  id: "a0000000-0000-4000-8000-000000000001",
  fullName: "SALUM HAMISI OMARY",
  storedName: "Salum Hamisi Omary",
  code: "SHO-041",
  phone: "+255712000401",
  whatsapp: null,
  email: null,
  status: "Approved",
  tag: "Approved",
  retired: false,
  switchedOff: false,
  account: "joined",
  sentAt: null,
  failedAt: null,
  joined: true,
  everSent: true,
  batchable: false,
  registeredAt: "2026-10-01T08:00:00Z",
  registeredOn: "2026-10-01",
  imported: false,
  importBatchId: null,
  approvedBy: null,
  approvedAt: null,
  ownDiscount: null,
  discount: 10000,
  leadCount: 0,
  notes: [],
  claims: [],
  ...change,
})
const holding =
  (cells: Record<string, CellValue>) =>
  (key: string): CellValue =>
    cells[key] ?? null

describe("what is typed", () => {
  it("reads mobiles, codes and amounts however they are spaced, and leaves the rest as typed", () => {
    for (const typed of ["0712 000 401", "712000401", "+255 712 000 401", "255712000401"]) expect(parseMobile(typed)).toBe("+255 712 000 401")
    expect([parseMobile("07120"), parseMobile("  ")]).toEqual(["07120", null])
    expect([parseCode("sho041"), parseCode(" SHO-041 "), parseCode("SH"), parseCode("")]).toEqual(["SHO-041", "SHO-041", "SH", null])
    expect([parseDiscount("12,000"), parseDiscount("0"), parseDiscount("12.5"), parseDiscount("ten"), parseDiscount("")]).toEqual([12000, 0, "12.5", "ten", null])
  })

  it.each<[string, CellValue, string | null]>([
    ["agent", "SALUM HAMISI", null],
    ["agent", null, "Type the full name."],
    ["mobile", "+255 712 000 999", null],
    ["mobile", "07120", "A mobile is 10 numbers, starting 07 or 06."],
    ["mobile", null, "A mobile is 10 numbers, starting 07 or 06."],
    ["code", "SKO-041", null],
    ["code", "SK", "A code is 3 letters, a hyphen and 3 numbers."],
    ["code", null, "A code is 3 letters, a hyphen and 3 numbers."],
    ["discount", 0, null],
    ["discount", 50000, null],
    ["discount", 50001, "Whole shillings between 0 and 50,000."],
    ["discount", null, "Whole shillings between 0 and 50,000."],
  ])("%s %j: %j", (key, value, why) => expect(checkCell(row(), key, holding({ [key]: value }))).toBe(why))

  it("leaves a value the record already has alone: no mobile, an old code", () => {
    expect(checkCell(row({ phone: null }), "mobile", holding({}))).toBeNull()
    expect(checkCell(row({ code: "OLDCODE" }), "code", holding({ code: "OLDCODE" }))).toBeNull()
  })
})

describe("locked cells", () => {
  it("locks every cell of a retired agent, and the code once applicants carry it", () => {
    for (const key of ["agent", "mobile", "code", "discount"]) expect(blockedWhy(key, row({ retired: true }))).toBe("A retired agent can't be edited.")
    expect(blockedWhy("code", row({ leadCount: 1 }))).toBe("This code is on students already.")
    expect(blockedWhy("agent", row({ leadCount: 1 }))).toBeNull()
    expect(blockedWhy("code", row())).toBeNull()
  })
})

describe("the code follows the name", () => {
  const name = "SALUM KHAMIS OMARY"
  // What the cells held until now: the name `before`, and `code`.
  const after = (to: CellValue, before: CellValue, code: string, agent = row()) =>
    afterEdit(agent, "agent", to, holding({ agent: to, code }), (key) => (key === "agent" ? { from: row().fullName, to: before } : { from: row().code, to: code })).map((change) => change.to)

  it("takes the new initials and keeps the number, name after name, and goes back with the name", () => {
    expect(after(name, row().fullName, "SHO-041")).toEqual(["SKO-041"])
    expect(after("ZALUM KHAMIS OMARY", name, "SKO-041")).toEqual(["ZKO-041"])
    expect(after(row().fullName, name, "SKO-041")).toEqual(["SHO-041"])
  })

  it("never writes over a code someone typed, the old one put back included", () => {
    expect(after(name, row().fullName, "ABC-123")).toEqual([])
    expect(after("ZALUM KHAMIS OMARY", name, "ABC-123")).toEqual([])
    expect(after(row().fullName, name, "ABC-123")).toEqual([])
    expect(after("ZALUM KHAMIS OMARY", name, "SHO-041")).toEqual([])
  })

  it("goes back with an emptied name and follows the next one; a typed code stays", () => {
    expect(after(null, name, "SKO-041")).toEqual(["SHO-041"])
    expect(after(name, null, "SHO-041")).toEqual(["SKO-041"])
    expect(after(null, name, "ABC-123")).toEqual([])
    expect(after(name, null, "ABC-123")).toEqual([])
  })

  it("follows from the record as a colleague left it", () => {
    const fresh = row({ fullName: "SALUM JUMA OMARY", code: "SJO-052" })
    expect(after("ZALUM KHAMIS OMARY", name, "SKO-041", fresh)).toEqual(["ZKO-052"])
    expect(after(fresh.fullName, name, "SKO-041", fresh)).toEqual(["SJO-052"])
    expect(after("ZALUM KHAMIS OMARY", name, "ABC-123", fresh)).toEqual([])
  })

  it("stays when applicants carry it", () => expect(after(name, row().fullName, "SHO-041", row({ leadCount: 2 }))).toEqual([]))
})

describe("the Save check", () => {
  const read = { movesSignIn: new Set([row().id]), fees: new Map([[row().id, 3]]) }
  const note = (changes: Record<string, CellValue>, key: string, found: Parameters<typeof changeNote>[3] = read) =>
    changeNote(row(), key, Object.fromEntries(Object.entries(changes).map(([each, to]) => [each, { from: null, to }])), found)

  it("warns that a mobile moves the sign-in, only for an agent who signs in with it", () => {
    const warn = "They sign in with this number. After saving, they use the new one."
    expect(note({ mobile: "x" }, "mobile")).toEqual({ warn })
    expect(note({ mobile: "x" }, "mobile", { ...read, movesSignIn: new Set() })).toEqual({})
    // Unread: said to anyone who has joined.
    expect(note({ mobile: "x" }, "mobile", { ...read, movesSignIn: null })).toEqual({ warn })
  })

  it("says which code stops working, and asks a reason for a discount alone", () => {
    expect(note({ agent: "SALUM KHAMIS OMARY", code: "SKO-041" }, "code")).toEqual({ warn: "Follows the name. SHO-041 stops working." })
    expect(note({ code: "ABC-123" }, "code")).toEqual({ warn: "SHO-041 stops working." })
    expect(note({ discount: 12000 }, "discount")).toEqual({ needsReason: true, warn: "3 unpaid interview fees will change." })
    expect(note({ discount: 12000 }, "discount", { ...read, fees: new Map([[row().id, 0]]) })).toEqual({ needsReason: true, warn: undefined })
    expect(note({ agent: "X" }, "agent")).toEqual({})
  })

  it("says so when a discount's fees could not be read: one agent's, or the whole read lost", () => {
    const unread = { needsReason: true, warn: "The families could not be listed just now. Try again in a moment." }
    expect(note({ discount: 12000 }, "discount", { ...read, fees: new Map([["another agent", 2]]) })).toEqual(unread)
    expect(note({ discount: 12000 }, "discount", { movesSignIn: null, fees: new Map() })).toEqual(unread)
  })
})

describe("the save", () => {
  it("sends mobiles as the record holds them", () => {
    expect(changesOf({ mobile: { from: "+255 712 000 401", to: "+255 712 000 999" }, discount: { from: 10000, to: 0 } })).toEqual([
      { field: "phone", from: "+255712000401", to: "+255712000999" },
      { field: "discount", from: 10000, to: 0 },
    ])
  })

  it("puts each answer on its cell, in today's words", () => {
    const id = row().id
    const [done, refused, gone] = tableAnswers([
      {
        agentId: id,
        status: "done",
        cells: [
          { field: "full_name", outcome: "refused", code: "partner_refused" },
          { field: "code", outcome: "refused", code: "edit", error: { kind: "code-taken", code: "SKO-041", holder: "ASHA JUMA" } },
          { field: "phone", outcome: "refused", code: "stale", now: "+255712000777", changedBy: null },
          { field: "discount", outcome: "refused", code: "failed" },
        ],
      },
      { agentId: "2", status: "refused", reason: "forbidden" },
      { agentId: "3", status: "refused", reason: "not_found" },
    ])
    expect(done).toEqual({
      id,
      status: "done",
      cells: {
        agent: { why: "Not saved. It saves together with Code.", partner: true },
        code: { why: "SKO-041 belongs to ASHA JUMA." },
        mobile: { why: "Someone else changed this. It now says +255 712 000 777." },
        discount: "left",
      },
    })
    expect(refused).toMatchObject({ status: "refused", why: "You don't have permission to edit Marketing Agents." })
    expect(gone).toMatchObject({ status: "gone", say: "This agent could not be found. Reload the page and try again." })
  })
})
