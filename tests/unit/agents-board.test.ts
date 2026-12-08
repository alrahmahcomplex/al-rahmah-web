import { describe, expect, it } from "vitest"

import {
  accountKind,
  agentsListHref,
  batchable,
  EMPTY_BOARD,
  matchesAgent,
  passes,
  type AgentRow,
  type BoardState,
} from "@/app/staff/agents/board"
import { codeLine, nameToSend, openDraft, typeCode, typeName, type EditAgent } from "@/app/staff/agents/edit-draft"
import { searchTerms } from "@/lib/list-board"
import type { AgentInviteNote } from "@/lib/services/agent-invites"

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
})

describe("filters", () => {
  const retired = row({ id: "r", tag: "Retired", retired: true, account: null })

  it("hides Retired records until Retired is picked", () => {
    expect(passes(retired, state(), [])).toBe(false)
    expect(passes(retired, state({ status: ["Retired"] }), [])).toBe(true)
    expect(passes(row(), state({ status: ["Retired"] }), [])).toBe(false)
  })
})

describe("the address", () => {

  it("leaves the defaults out", () => {
    expect(agentsListHref()).toBe("/staff/agents")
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
