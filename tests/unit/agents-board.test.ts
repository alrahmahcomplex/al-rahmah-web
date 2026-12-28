import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ staff: vi.fn(), record: vi.fn(), rows: vi.fn(), batch: vi.fn(), pdf: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: async () => mocks.staff() }))
vi.mock("@/lib/services/staff-auth", () => ({ getStaffUser: async () => ({ ok: true, data: mocks.staff() }) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: mocks.record }))
vi.mock("@/lib/services/marketing-agents", () => ({ listAllAgents: async () => ({ ok: true, data: [] }) }))
vi.mock("@/lib/services/agent-import", () => ({ getAgentImport: mocks.batch }))
vi.mock("@/app/staff/agents/agent-rows", () => ({ readAgentRows: mocks.rows }))

// The real PDF, keeping the page it was asked to draw.
vi.mock("@/lib/table-pdf", async (original) => {
  const real = await original<typeof import("@/lib/table-pdf")>()
  return { ...real, tablePdf: (paper: Parameters<typeof real.tablePdf>[0]) => (mocks.pdf(paper), real.tablePdf(paper)) }
})

import { exportTable, printTable } from "@/app/staff/_table/take-out"
import { AGENT_COLUMNS, AGENTS_TABLE, agentsListHref, movedAddress, type AgentRow } from "@/app/staff/agents/board"
import { AGENTS_SOURCE } from "@/app/staff/agents/table-source"
import { searchTerms } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { resetFilters, shownColumns } from "@/lib/table-board"
import { filtersOnWords, parseTableState, passes, sortRows, startTable, tableQuery } from "@/lib/table-page"

// Marketing Agents on the standard table (#818): the lists its addresses open,
// Retired hidden at first, and what Export and Print take.

const BATCH = "b0000000-0000-4000-8000-000000000001"
const row = (n: number, change: Partial<AgentRow>): AgentRow => ({
  id: `a0000000-0000-4000-8000-00000000000${n}`,
  fullName: `SAMPLE ${n}`,
  storedName: `Sample ${n}`,
  code: `SMP-00${n}`,
  phone: `+25570000000${n}`,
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
  registeredAt: `2026-10-0${n}T08:00:00Z`,
  registeredOn: `2026-10-0${n}`,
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
const ROWS = [
  row(1, { fullName: "ASHA SAMPLE", leadCount: 3, importBatchId: BATCH }),
  row(2, { status: "Pending", tag: "Pending", account: null, phone: null }),
  row(3, { tag: "Switched off", switchedOff: true, account: "not_invited", discount: 5000, ownDiscount: 5000 }),
  row(4, { tag: "Retired", retired: true, account: null, leadCount: 1, importBatchId: BATCH }),
  row(5, { account: "failed" }),
]

const stateOf = (address: string) => parseTableState(AGENTS_TABLE, new URLSearchParams(address))
const listed = (address: string) => {
  const state = stateOf(address)
  return sortRows(
    AGENTS_TABLE,
    ROWS.filter((each) => passes(AGENTS_TABLE, each, state, searchTerms(state.q))),
    state.sort,
  ).map((each) => Number(each.id.slice(-1)))
}
const words = (address: string, start = false, keys: readonly string[] = AGENT_COLUMNS.map(({ key }) => key)) => {
  const state = stateOf(address)
  return filtersOnWords(AGENTS_TABLE, keys, ROWS, state, searchTerms(state.q), { start })
}

describe("the addresses", () => {
  it.each<[string, number[]]>([
    ["", [5, 3, 2, 1]],
    ["status=all", [5, 3, 2, 1]],
    ["status=every", [5, 4, 3, 2, 1]],
    ["status=retired", [4]],
    ["status=approved,switched-off", [5, 3, 1]],
    ["account=joined", [1]],
    ["account=none", [2]],
    ["reg=2026-10-03", [3]],
    ["name=ASHA SAMPLE", [1]],
    ["mobile=%2B255 700 000 005", [5]],
    ["code-not=SMP-001", [5, 3, 2]],
    ["discount=5000", [3]],
    ["discount=5000&discount=10000", [5, 3, 2, 1]],
    ["applicants=1..", [1]],
    [`import=${BATCH.toUpperCase()}`, [1]],
    ["import=nope", [5, 3, 2, 1]],
    ["q=0700000005", [5]],
    ["q=asha", [1]],
    ["sort=name&dir=asc", [1, 2, 3, 5]],
    ["sort=registered&dir=asc", [1, 2, 3, 5]],
    ["sort=mobile&dir=asc", [1, 3, 5, 2]],
  ])("%s lists %j", (address, ids) => expect(listed(address)).toEqual(ids))

  it("before #669 and #818 go to the same rows", () => {
    const moved = (address: string) => movedAddress(new URLSearchParams(address))
    expect(listed(moved("account=no-account&status=approved")!.split("?")[1])).toEqual([5, 3])
    expect(moved("apps=has")).toBe("/staff/agents?applicants=1..")
    expect(moved("apps=none&q=a")).toBe("/staff/agents?q=a&applicants=0")
    for (const same of ["", "account=joined&status=retired", `import=${BATCH}`, "q=a+b&name=ASHA+SAMPLE"]) expect(moved(same)).toBeNull()
  })

  // Before #818 the Filter menu's Applicants group and the column's own list could both be on.
  it.each<[string, string, number[]]>([
    ["apps=has&applicants=0", "applicants-none=1", []],
    ["apps=has&applicants=0&applicants=3", "applicants=3", [1]],
    ["apps=has&applicants-not=2", "applicants-not=0&applicants-not=2", [1]],
    ["apps=has&applicants-not=3", "applicants-not=0&applicants-not=3", []],
    ["apps=has&applicants-none=1", "applicants-none=1", []],
    ["apps=none&applicants=0&applicants=3", "applicants=0", [5, 3, 2]],
    ["apps=none&applicants=3", "applicants-none=1", []],
    ["apps=none&applicants-not=3", "applicants=0", [5, 3, 2]],
    ["apps=none&applicants-not=0", "applicants-none=1", []],
    ["apps=none&applicants-none=1", "applicants-none=1", []],
  ])("%s keeps what both filters meant: %s", (old, now, ids) => {
    expect(movedAddress(new URLSearchParams(old))).toBe(`/staff/agents?${now}`)
    expect(listed(now)).toEqual(ids)
  })

  it("an apps the list never wrote goes to the plain list", () => {
    expect(movedAddress(new URLSearchParams("apps=foo"))).toBe("/staff/agents")
    expect(movedAddress(new URLSearchParams("apps=foo&applicants-not=2"))).toBe("/staff/agents?applicants-not=2")
  })

  it("leave out the statuses the page starts with, and say when they are taken off", () => {
    expect(agentsListHref()).toBe("/staff/agents")
    expect(agentsListHref({ q: "SMP-001" })).toBe("/staff/agents?q=SMP-001")
    for (const address of ["status=every", "status=retired", "status=pending%2Capproved%2Cswitched-off%2Cretired"]) expect(tableQuery(AGENTS_TABLE, stateOf(address)).toString()).toBe(address)
    expect(tableQuery(AGENTS_TABLE, stateOf("status=switched-off,pending,approved")).toString()).toBe("")
  })
})

describe("Retired hidden at first", () => {
  it("is what clearing the filters and hiding Status go back to", () => {
    const start = startTable(AGENTS_TABLE).filters
    expect(stateOf("").filters).toEqual(start)
    for (const address of ["status=every", "status=retired"]) expect(resetFilters(AGENT_COLUMNS, stateOf(address).filters, ["status"])).toEqual(start)
    expect(resetFilters(AGENT_COLUMNS, start, ["status", "account"])).toBe(start)
  })

  it("lets Status be hidden, and shows it when the address changes it", () => {
    const shown = (address: string) => shownColumns(AGENT_COLUMNS, new Set(["status"]), stateOf(address)).includes("status")
    expect([shown(""), shown("status=every"), shown("status=retired")]).toEqual([false, true, true])
  })

  it("is quiet on screen until it changes, and always said on paper", () => {
    expect(words("")).toEqual([])
    expect(words("account=joined")).toEqual(["Joined"])
    expect(words("status=every")).toEqual(["Every status"])
    expect(words("status=retired")).toEqual(["Retired"])
    expect(words("", true)).toEqual(["Every status but Retired"])
    expect(words("account=joined", true, ["agent", "account"])).toEqual(["Joined", "Every status but Retired"])
    expect(words("status=pending,approved,retired", true)).toEqual(["Pending, Approved, Retired"])
  })
})

describe("Export and Print", () => {
  const KEYS = AGENT_COLUMNS.map(({ key }) => key)
  const signIn = (...permissions: Permission[]) => mocks.staff.mockReturnValue({ name: "Test Manager", permissions })
  const post = async (scope: string, list = "", columns: string[] = KEYS) => {
    const body = new URLSearchParams([["year", ""], ["scope", scope], ["output", "csv"], ["list", list], ...columns.map((key) => ["col", key])])
    const answer = await exportTable(AGENTS_SOURCE, new Request("https://staff.example/export", { method: "POST", body }))
    return { status: answer.status, lines: (await answer.text()).replace("\ufeff", "").trim().split(/\r?\n/) }
  }

  beforeEach(() => {
    mocks.record.mockReset().mockResolvedValue({ ok: true, data: null })
    mocks.rows.mockReset().mockResolvedValue({ rows: ROWS, emailUnknown: false, claimsUnknown: false })
    mocks.batch.mockReset().mockResolvedValue({ ok: true, data: { fileName: "sample.csv", importedAt: "2026-10-01T08:00:00Z", importedBy: "Test Manager" } })
    signIn("leads.view", "leads.export")
  })

  it("Current view leaves Retired out as the screen does; the other two take everyone", async () => {
    expect((await post("current_view")).lines).toHaveLength(5)
    expect((await post("current_view")).lines.join()).not.toContain("Retired")
    for (const scope of ["unfiltered", "full"]) expect((await post(scope)).lines).toHaveLength(6)
    expect((await post("current_view", "status=every")).lines).toHaveLength(6)
  })

  it.each(["current_view", "unfiltered", "full"])("%s holds Mobile only for staff with leads.export, whatever is asked for", async (scope) => {
    expect((await post(scope)).lines[0]).toBe("Registered,Agent,Mobile,Code,Status,Account,Discount,Applicants")
    signIn("leads.view")
    const without = (await post(scope)).lines
    expect(without[0]).toBe("Registered,Agent,Code,Status,Account,Discount,Applicants")
    expect(without.join()).not.toMatch(/255/)
    expect(mocks.record.mock.lastCall?.[1]).toMatchObject({ kind: "agents", enrollmentYear: null, columns: KEYS.filter((key) => key !== "mobile") })
    if (scope !== "full") expect((await post(scope, "", ["mobile"])).status).toBe(400)
    expect(JSON.stringify(await printTable(AGENTS_SOURCE, { year: "", scope, list: "mobile=%2B255 700 000 005", columns: KEYS }))).not.toMatch(/255/)
  })

  it.each([
    ["a search for a mobile", "q=0700000005", ["SMP-005"]],
    ["a filter on Mobile", "mobile=%2B255 700 000 005", ["SMP-005"]],
    ["a sort by Mobile", "sort=mobile&dir=desc", ["SMP-005", "SMP-003", "SMP-001", "SMP-002"]],
  ])("%s puts no mobile on the printed page or the PDF without leads.export", async (_, list, codes) => {
    const papers = async () => {
      const printed = await printTable(AGENTS_SOURCE, { year: "", scope: "current_view", list, columns: KEYS })
      if (!printed.ok) throw new Error(printed.message)
      mocks.pdf.mockClear()
      const body = new URLSearchParams([["year", ""], ["scope", "current_view"], ["output", "pdf"], ["list", list], ...KEYS.map((key) => ["col", key])])
      expect((await exportTable(AGENTS_SOURCE, new Request("https://staff.example/export", { method: "POST", body }))).status).toBe(200)
      expect(mocks.pdf).toHaveBeenCalledOnce()
      return [printed.table, mocks.pdf.mock.lastCall![0]].map((paper) => JSON.stringify(paper))
    }
    const mobile = /255|700 ?000/
    for (const paper of await papers()) expect(paper).toMatch(mobile)
    signIn("leads.view")
    for (const paper of await papers()) {
      expect(paper).not.toMatch(mobile)
      expect(paper).not.toContain("Mobile")
      // The same rows in the same order as the screen.
      expect(paper.match(/SMP-\d+/g)).toEqual(codes)
    }
  })

  it("the paper names the import a link opened, and reads its name only then", async () => {
    const print = (scope: string, list: string) => printTable(AGENTS_SOURCE, { year: "", scope, list, columns: KEYS })
    expect(await print("current_view", `import=${BATCH}`)).toMatchObject({
      count: 1,
      table: { title: "Marketing Agents", school: "Al-Rahmah Schools", filters: [expect.stringMatching(/^Agents created by the import of sample\.csv on .+ by Test Manager$/), "Every status but Retired"] },
    })
    expect(mocks.batch).toHaveBeenCalledWith(expect.anything(), BATCH)
    mocks.batch.mockClear()
    expect(await print("full", `import=${BATCH}`)).toMatchObject({ count: 5, table: { filters: [] } })
    expect(await print("current_view", "")).toMatchObject({ table: { filters: ["Every status but Retired"] } })
    expect(mocks.batch).not.toHaveBeenCalled()
    mocks.batch.mockResolvedValue({ ok: true, data: null })
    expect(await print("current_view", `import=${BATCH}`)).toMatchObject({ table: { filters: ["Agents created by an import that can't be found", "Every status but Retired"] } })
  })

  it("nothing leaves when the accounts could not be read", async () => {
    mocks.rows.mockResolvedValue({ rows: ROWS, emailUnknown: true, claimsUnknown: false })
    expect((await post("full")).status).toBe(503)
    expect(mocks.record).not.toHaveBeenCalled()
  })
})
