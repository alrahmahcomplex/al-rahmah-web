import { describe, expect, it } from "vitest"

import {
  accountKind,
  agentsListHref,
  batchable,
  codeMarks,
  EMPTY_BOARD,
  matchesAgent,
  parseBoard,
  passes,
  phoneMarks,
  sortRows,
  type AgentRow,
  type BoardState,
} from "@/app/staff/agents/board"
import { codeLine, draftChanged, nameToSend, openDraft, typeCode, typeName, type EditAgent } from "@/app/staff/agents/edit-draft"
import { searchTerms } from "@/lib/list-board"
import type { AgentInviteNote } from "@/lib/services/agent-invites"

// The Marketing Agents list's rules (#669, spec #666 decisions 9–14): search,
// filters, sort, the address, the Account column, and the Edit agent boxes.

const IMPORT = "c0c0c0c0-0000-4000-8000-000000000669"

function row(overrides: Partial<AgentRow> = {}): AgentRow {
  return {
    id: "a0a0a0a0-0000-4000-8000-000000000001",
    fullName: "NEEMA ASHA JUMA",
    storedName: "Neema Asha Juma",
    code: "NAJ-101",
    phone: "+255712000401",
    whatsapp: null,
    email: "neema@example.test",
    status: "Approved",
    tag: "Approved",
    retired: false,
    switchedOff: false,
    account: "invited",
    sentAt: null,
    failedAt: null,
    joined: false,
    everSent: false,
    registeredAt: "2026-11-20T07:00:00Z",
    registeredOn: "2026-11-20",
    imported: false,
    importBatchId: null,
    approvedBy: null,
    approvedAt: null,
    ownDiscount: null,
    discount: 10_000,
    batchable: false,
    leadCount: 0,
    notes: [],
    claims: [],
    ...overrides,
  }
}

const state = (changes: Partial<BoardState> = {}): BoardState => ({ ...EMPTY_BOARD, ...changes })
const finds = (r: AgentRow, q: string) => matchesAgent(r, searchTerms(q))

describe("search", () => {
  const agent = row()

  it("finds the start of any part of the name, the start of the code, and the code's number", () => {
    expect(finds(agent, "asha")).toBe(true)
    expect(finds(agent, "ju")).toBe(true)
    expect(finds(agent, "naj")).toBe(true)
    expect(finds(agent, "101")).toBe(true)
    expect(finds(agent, "sha")).toBe(false)
  })

  it("finds the mobile from three digits, with or without the leading 0 or +255", () => {
    expect(finds(agent, "0712")).toBe(true)
    expect(finds(agent, "712 000")).toBe(true)
    expect(finds(agent, "+255 712")).toBe(true)
    expect(finds(agent, "0712 000 401")).toBe(true)
    expect(finds(agent, "0713")).toBe(false)
  })

  it("needs every word to find the agent", () => {
    expect(finds(agent, "neema juma")).toBe(true)
    expect(finds(agent, "neema baraka")).toBe(false)
  })

  it("finds a code's number without its leading zeros, and marks the digits it matched", () => {
    const zero = row({ code: "SHO-041" })
    expect(finds(zero, "41")).toBe(true)
    expect(finds(zero, "041")).toBe(true)
    expect(finds(zero, "14")).toBe(false)
    expect(codeMarks(zero, searchTerms("41"))).toEqual([[5, 7]])
    expect(codeMarks(zero, searchTerms("04"))).toEqual([[4, 6]])
    // Typed zeros stand for the number's own.
    expect(finds(row({ code: "SHO-410" }), "041")).toBe(false)
    expect(finds(row({ code: "SHO-100" }), "01")).toBe(false)
  })

  it("marks the part of the code and the mobile it matched", () => {
    expect(codeMarks(agent, searchTerms("na"))).toEqual([[0, 2]])
    expect(codeMarks(agent, searchTerms("10"))).toEqual([[4, 6]])
    expect(phoneMarks(agent, "+255 712 000 401", searchTerms("0712"))).toEqual([[0, 8]])
    expect(phoneMarks(agent, "+255 712 000 401", searchTerms("0712 000"))).toEqual([[0, 12]])
  })
})

describe("filters", () => {
  const retired = row({ id: "r", tag: "Retired", retired: true, account: null })
  const pending = row({ id: "p", status: "Pending", tag: "Pending", account: "claim" })
  const own = row({ id: "o", ownDiscount: 30_000, discount: 30_000, leadCount: 4 })

  it("hides Retired records until Retired is picked", () => {
    expect(passes(retired, state(), [])).toBe(false)
    expect(passes(retired, state({ status: ["Retired"] }), [])).toBe(true)
    expect(passes(row(), state({ status: ["Retired"] }), [])).toBe(false)
  })

  it("picks several statuses and accounts at once", () => {
    const picked = state({ status: ["Pending", "Approved"], account: ["claim", "invited"] })
    expect(passes(pending, picked, [])).toBe(true)
    expect(passes(row(), picked, [])).toBe(true)
    expect(passes(row({ account: "joined" }), picked, [])).toBe(false)
  })

  it("narrows by the discount, the applicants and one import", () => {
    expect(passes(own, state({ disc: "own" }), [])).toBe(true)
    expect(passes(row(), state({ disc: "own" }), [])).toBe(false)
    expect(passes(own, state({ apps: "none" }), [])).toBe(false)
    expect(passes(row({ importBatchId: IMPORT }), state({ importBatch: IMPORT }), [])).toBe(true)
    expect(passes(row(), state({ importBatch: IMPORT }), [])).toBe(false)
  })

  it("leaves out the filter it is asked to skip, for that filter's own list", () => {
    expect(passes(retired, state(), [], "status")).toBe(true)
    expect(passes(row(), state({ account: ["joined"] }), [], "account")).toBe(true)
  })
})

describe("sort", () => {
  const older = row({ id: "1", fullName: "BARAKA JUMA", registeredAt: "2026-10-01T07:00:00Z", leadCount: 7 })
  const newer = row({ id: "2", fullName: "ZAINABU ALI", registeredAt: "2026-11-01T07:00:00Z", leadCount: 2 })

  it("shows the newest registration first until a column is sorted", () => {
    expect(sortRows([older, newer], null).map((r) => r.id)).toEqual(["2", "1"])
    expect(sortRows([newer, older], { key: "name", dir: "asc" }).map((r) => r.id)).toEqual(["1", "2"])
    expect(sortRows([older, newer], { key: "applicants", dir: "desc" }).map((r) => r.id)).toEqual(["1", "2"])
  })
})

describe("the address", () => {
  const params = (query: string) => new URLSearchParams(query)

  it("writes a list and reads it back the same", () => {
    const list = state({
      q: "neema",
      reg: "2026-11-20",
      status: ["Pending", "Retired"],
      account: ["failed", "claim"],
      disc: "own",
      apps: "has",
      importBatch: IMPORT,
      sort: { key: "code", dir: "desc" },
      page: 2,
      open: "a0a0a0a0-0000-4000-8000-000000000001",
    })
    const href = agentsListHref(list)
    expect(href.startsWith("/staff/agents?")).toBe(true)
    expect(parseBoard(params(href.split("?")[1]))).toEqual({ ...list, account: ["failed", "claim"] })
  })

  it("leaves the defaults out", () => {
    expect(agentsListHref()).toBe("/staff/agents")
  })

  it("reads the addresses of the list before #669 as the same lists", () => {
    expect(parseBoard(params("status=all&q=NAJ-101"))).toMatchObject({ status: [], q: "NAJ-101" })
    expect(parseBoard(params("status=retired")).status).toEqual(["Retired"])
    expect(parseBoard(params("status=pending")).status).toEqual(["Pending"])
    expect(parseBoard(params("account=awaiting-confirmation")).account).toEqual(["claim"])
    // A failed send left these lists' old account state as it was, so they still hold the failed ones.
    expect(parseBoard(params("account=link-expired")).account).toEqual(["failed", "expired"])
    expect(parseBoard(params("account=invite-not-sent")).account).toEqual(["not_invited", "failed"])
    // Old account links carried the status they were opened from; the account took its place.
    expect(parseBoard(params("status=pending&account=link-expired"))).toMatchObject({ status: [], account: ["failed", "expired"] })
    expect(parseBoard(params(`status=all&import=${IMPORT}`)).importBatch).toBe(IMPORT)
  })

  it("ignores what it can't read", () => {
    expect(parseBoard(params("status=rejected&reg=yesterday&import=nope&open=1&sort=age&dir=asc&page=-2"))).toEqual(EMPTY_BOARD)
  })
})

describe("the Account column", () => {
  const note = (overrides: Partial<AgentInviteNote> = {}): AgentInviteNote => ({
    email: "neema@example.test",
    state: "invited",
    sentAt: "2026-11-20T07:00:00Z",
    lastAttempt: null,
    joined: false,
    ...overrides,
  })
  const approved = { status: "Approved" as const, retired: false }
  const now = new Date("2026-11-20T12:00:00Z").getTime()

  it("names the account state", () => {
    expect(accountKind(approved, note(), now)).toBe("invited")
    expect(accountKind(approved, note({ state: "invite_not_sent", sentAt: null }), now)).toBe("not_invited")
    expect(accountKind(approved, note({ state: "invite_expired" }), now)).toBe("expired")
    expect(accountKind(approved, note({ state: "joined", joined: true }), now)).toBe("joined")
    expect(accountKind(approved, note({ state: "no_email", email: null }), now)).toBe("no_email")
  })

  it("shows Email to confirm for a Pending agent with an open claim", () => {
    expect(accountKind({ status: "Pending", retired: false }, note({ state: "awaiting_confirmation", sentAt: null }), now)).toBe("claim")
  })

  it("shows Invite failed when the latest attempt failed after the last invite went", () => {
    const failed = { result: "smtp_error", errorCode: null, at: "2026-11-20T08:00:00Z" }
    expect(accountKind(approved, note({ lastAttempt: failed }), now)).toBe("failed")
    expect(accountKind(approved, note({ state: "invite_not_sent", sentAt: null, lastAttempt: failed }), now)).toBe("failed")
    expect(accountKind(approved, note({ lastAttempt: { ...failed, at: "2026-11-19T08:00:00Z" } }), now)).toBe("invited")
  })

  it("works out a switched-off agent's account from the same facts", () => {
    expect(accountKind(approved, note({ state: "switched_off" }), now)).toBe("invited")
    expect(accountKind(approved, note({ state: "switched_off", sentAt: "2026-11-18T07:00:00Z" }), now)).toBe("expired")
    expect(accountKind(approved, note({ state: "switched_off", joined: true }), now)).toBe("joined")
  })

  it("marks the agents Send invites picks: Approved and switched on, with no invite yet or an expired one", () => {
    expect(batchable("Approved", { state: "invite_not_sent" })).toBe(true)
    expect(batchable("Approved", { state: "invite_expired" })).toBe(true)
    expect(batchable("Approved", { state: "invited" })).toBe(false)
    expect(batchable("Approved", { state: "no_email" })).toBe(false)
    expect(batchable("Switched off", { state: "invite_expired" })).toBe(false)
    expect(batchable("Pending", { state: "invite_not_sent" })).toBe(false)
    expect(batchable("Approved", undefined)).toBe(false)
  })

  it("has none for a retired record", () => {
    expect(accountKind({ status: "Approved", retired: true }, note(), now)).toBeNull()
  })
})

describe("the Edit agent boxes", () => {
  const agent: EditAgent = { fullName: "NEEMA ASHA JUMA", phone: "+255712000401", whatsapp: null, email: null, code: "NAJ-101", leadCount: 0 }

  it("open as the record is, and Save stays off until a box changes", () => {
    const draft = openDraft(agent)
    expect(draft).toMatchObject({ fullName: "NEEMA ASHA JUMA", phone: "+255 712 000 401", whatsapp: "", email: "", code: "NAJ-101" })
    expect(draftChanged(draft, agent)).toBe(false)
    expect(draftChanged({ ...draft, whatsapp: "0712 000 402" }, agent)).toBe(true)
    expect(draftChanged({ ...draft, email: "  " }, agent)).toBe(false)
  })

  it("let the code follow a corrected name until the Code box is typed in", () => {
    const renamed = typeName(openDraft(agent), agent, "neema amina juma")
    expect(renamed).toMatchObject({ fullName: "NEEMA AMINA JUMA", code: "NAJ-101" })
    const moved = typeName(openDraft(agent), agent, "NEEMA ASHA KASSIM")
    expect(moved.code).toBe("NAK-101")
    expect(codeLine(moved, agent)).toBe("Follows the name. NAJ-101 stops working.")

    const typed = typeCode(moved, "NJK-101")
    expect(typeName(typed, agent, "BARAKA ALI JUMA").code).toBe("NJK-101")
    expect(codeLine(typed, agent)).toBe("NAJ-101 stops working.")
  })

  it("send the record's own spelling of a name left as shown, in capitals", () => {
    const shown = { ...agent, storedName: "Neema Asha Juma" }
    expect(nameToSend(openDraft(agent), shown)).toBe("Neema Asha Juma")
    expect(nameToSend({ ...openDraft(agent), whatsapp: "0712 000 402" }, shown)).toBe("Neema Asha Juma")
    expect(nameToSend(typeName(openDraft(agent), agent, "neema  amina juma "), shown)).toBe("NEEMA AMINA JUMA")
  })

  it("keep a code applicants carry", () => {
    const carried = { ...agent, leadCount: 3 }
    expect(typeName(openDraft(carried), carried, "BARAKA ALI JUMA").code).toBe("NAJ-101")
  })
})
