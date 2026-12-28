import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ staff: vi.fn(), record: vi.fn(), read: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: async () => mocks.staff() }))
vi.mock("@/lib/services/staff-auth", () => ({ getStaffUser: async () => ({ ok: true, data: mocks.staff() }) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: mocks.record }))

import { readSeenRows, seenRows } from "@/app/staff/_table/seen-rows"
import { exportTable, printTable, type TableSource } from "@/app/staff/_table/take-out"
import type { Permission } from "@/lib/permissions"
import type { StaffMember } from "@/lib/services/staff-auth"
import { EMPTY_TABLE } from "@/lib/table-page"

import { CONTACTS, CONTACTS_TABLE, type Contact } from "../support/contacts-table"

// Export and Print for any page (#815), on a made-up one. The Interviews
// table's own are in interviews-files.test.ts.

const SOURCE: TableSource<Contact> = { table: CONTACTS_TABLE, kind: "interviews", opens: (staff) => staff.permissions.includes("leads.view"), readRows: mocks.read }
const ALL = ["name", "phone", "paid", "status"]
const signIn = (...permissions: Permission[]) => mocks.staff.mockReturnValue({ name: "Test Manager", permissions: ["school.primary", ...permissions] })

const post = (fields: { scope?: string; output?: string; list?: string; columns?: string[] } = {}) => {
  const { scope = "current_view", output = "csv", list = "", columns = ALL } = fields
  const body = new URLSearchParams([["year", ""], ["scope", scope], ["output", output], ["list", list], ...columns.map((key) => ["col", key])])
  return exportTable(SOURCE, new Request("https://staff.example/export", { method: "POST", body }))
}
const linesOf = async (answer: Response) => (await answer.text()).replace("\ufeff", "").trim().split(/\r?\n/)

beforeEach(() => {
  mocks.record.mockReset().mockResolvedValue({ ok: true, data: null })
  mocks.read.mockReset().mockResolvedValue({ ok: true, data: CONTACTS })
  signIn("leads.view", "leads.export")
})

const SCOPES = ["current_view", "unfiltered", "full"]

// What everyone who opens the page sees (`needsToTakeOut`).
describe("a column that needs a permission to be taken out", () => {
  it.each(SCOPES)("goes out with %s only for someone who holds it, whatever the browser asked for", async (scope) => {
    expect((await linesOf(await post({ scope })))[0]).toBe("Name,Phone,Paid,Status")
    signIn("leads.view")
    const without = await linesOf(await post({ scope }))
    expect(without[0]).toBe("Name,Paid,Status")
    expect(without.join()).not.toContain("2557")
    expect(mocks.record.mock.lastCall?.[1].columns).toEqual(["name", "paid", "status"])
  })

  it("stays off the printed page and its Filtered by line too", async () => {
    const ask = { year: "", scope: "current_view", list: "phone=%2B255700000001", columns: ALL }
    const whole = await printTable(SOURCE, ask)
    expect(whole).toMatchObject({ ok: true, count: 1, table: { filters: ["Phone: +255700000001"], rows: [["SAMPLE ONE", "+255700000001", "TZS 5000", "Active"]] } })
    signIn("leads.view")
    const without = await printTable(SOURCE, ask)
    expect(without).toMatchObject({ ok: true, count: 1, table: { filters: [], rows: [["SAMPLE ONE", "TZS 5000", "Active"]] } })
    expect(JSON.stringify(without)).not.toContain("2557")
  })

  it("still filters and sorts for someone without it, so Current view holds the rows on their screen", async () => {
    signIn("leads.view")
    expect(await linesOf(await post({ list: "phone=%2B255700000002", columns: ["name"] }))).toEqual(["Name", "SAMPLE TWO"])
    expect(await linesOf(await post({ list: "sort=phone&dir=desc", columns: ["name"] }))).toEqual(["Name", "SAMPLE TWO", "SAMPLE ONE", "SAMPLE THREE"])
  })

  it("is refused when it is all that was asked for", async () => {
    signIn("leads.view")
    expect((await post({ columns: ["phone"] })).status).toBe(400)
    expect(mocks.record).not.toHaveBeenCalled()
  })
})

// What only some who open the page may see (`needsToSee`).
describe("a column that needs a permission to be seen", () => {
  const EVERY = ["name", "phone", "guardian", "paid", "status"]
  // Each would tell the value by the rows that come back, their count or their order.
  const GUESSES = ["guardian=%2B255600000001", "guardian=%2B255600000009", "sort=guardian&dir=asc", "sort=guardian&dir=desc", "guardian=%2B255600000002&sort=guardian&dir=desc"]
  const print = (scope: string, list: string, columns = ALL) => printTable(SOURCE, { year: "", scope, list, columns })

  it.each(SCOPES)("is there with %s for someone who holds it, and for nobody else, whatever they ask for", async (scope) => {
    signIn("leads.view", "leads.export", "leads.edit")
    expect((await linesOf(await post({ scope, columns: EVERY })))[0]).toBe("Name,Phone,Guardian,Paid,Status")
    expect(await print(scope, "", EVERY)).toMatchObject({ ok: true, table: { columns: ["Name", "Phone", "Guardian", "Paid", "Status"] } })

    signIn("leads.view", "leads.export")
    mocks.record.mockClear()
    // Asked for, it is refused as a column that was never there is.
    for (const columns of [EVERY, ["guardian"], ["nothing"]]) {
      const refused = await post({ scope, columns })
      expect([refused.status, await refused.text()]).toEqual([400, "This could not be read. Reload the page and try again."])
      expect(await print(scope, "", columns)).toEqual({ ok: false, message: "This could not be read. Reload the page and try again." })
    }
    expect(mocks.record).not.toHaveBeenCalled()
    const without = await linesOf(await post({ scope }))
    expect(without[0]).toBe("Name,Phone,Paid,Status")
    expect(without.join()).not.toContain("2556")
    expect(mocks.record.mock.lastCall?.[1].columns).toEqual(ALL)
  })

  it.each(SCOPES)("tells nothing by a made-up filter or sort with %s", async (scope) => {
    signIn("leads.view", "leads.export")
    const file = await post({ scope })
    const [plain, count, paper] = [await file.text(), file.headers.get("X-Row-Count"), await print(scope, "")]
    expect(count).toBe("3")
    for (const list of GUESSES) {
      const guess = await post({ scope, list })
      expect([list, await guess.text(), guess.headers.get("X-Row-Count")]).toEqual([list, plain, count])
      expect(mocks.record.mock.lastCall?.[1].rowCount).toBe(3)
      expect([list, await print(scope, list)]).toEqual([list, paper])
    }
  })

  it("isn't found by the search, though the page's own search reads it", async () => {
    const list = "q=255600000001"
    signIn("leads.view", "leads.edit")
    expect(await linesOf(await post({ list, columns: ["name"] }))).toEqual(["Name", "SAMPLE THREE"])
    expect(await print("current_view", list, ["name"])).toMatchObject({ count: 1 })
    signIn("leads.view")
    expect((await post({ list, columns: ["name"] })).headers.get("X-Row-Count")).toBe("0")
    expect(await print("current_view", list, ["name"])).toMatchObject({ count: 0, table: { rows: [] } })
  })

  it("is gone from the rows a page sends the browser, read by the page or by its source", async () => {
    const staff = (...permissions: Permission[]) => ({ permissions }) as unknown as StaffMember
    const ask = { year: null, state: EMPTY_TABLE }
    for (const rows of [seenRows(CONTACTS_TABLE, staff("leads.view"), CONTACTS), await readSeenRows(SOURCE, {} as never, { ...ask, staff: staff("leads.view") }).then((read) => (read.ok ? read.data : null))]) {
      expect(rows).toHaveLength(3)
      expect(JSON.stringify(rows)).not.toContain("2556")
    }
    expect(seenRows(CONTACTS_TABLE, staff("leads.edit"), CONTACTS)).toBe(CONTACTS)
    expect(await readSeenRows(SOURCE, {} as never, { ...ask, staff: staff("leads.edit") })).toEqual({ ok: true, data: CONTACTS })
  })

  it("filters, sorts and is named in Filtered by for someone who holds it", async () => {
    signIn("leads.view", "leads.edit")
    expect(await print("current_view", GUESSES[0], ["name", "guardian"])).toMatchObject({ count: 1, table: { filters: ["Guardian: +255600000001"], rows: [["SAMPLE THREE", "+255600000001"]] } })
    expect(await linesOf(await post({ scope: "full", list: GUESSES[3] }))).toEqual(["Name,Guardian,Paid,Status", expect.stringContaining("SAMPLE ONE"), expect.stringContaining("SAMPLE TWO"), expect.stringContaining("SAMPLE THREE")])
  })
})

describe("what leaves", () => {
  it("is read with the year, the person and the list as its address has it", async () => {
    await post({ scope: "full", list: "q=one&batch=a&status=Active&guardian=%2B255600000001" })
    expect(mocks.read).toHaveBeenCalledTimes(1)
    const [, ask] = mocks.read.mock.lastCall!
    expect(ask).toMatchObject({ year: null, staff: { name: "Test Manager" }, state: { q: "one", own: { batch: "a" } } })
    expect(Object.keys(ask.state.filters)).toEqual(["status"])
  })

  it("is named without a year on a page that has none, and recorded as it went", async () => {
    const answer = await post({ list: "status=Active&sort=paid&dir=desc" })
    expect(answer.headers.get("Content-Disposition")).toBe('attachment; filename="contacts.csv"')
    expect(answer.headers.get("Cache-Control")).toBe("no-store")
    expect(await linesOf(answer)).toEqual(["Name,Phone,Paid,Status", "SAMPLE THREE,,7000,Active", expect.stringContaining("SAMPLE ONE")])
    expect(mocks.record.mock.lastCall?.[1]).toEqual({ kind: "interviews", columns: ALL, rowCount: 2, output: "csv", enrollmentYear: null, scope: "current_view" })
    expect(await printTable(SOURCE, { year: "", scope: "full", list: "", columns: ALL })).toMatchObject({ table: { title: "Contacts", school: "Al-Rahmah Schools", nouns: ["contact", "contacts"] } })
  })

  it("keeps to the list a link opened in Current view, and says so", async () => {
    const ask = { year: "", list: "batch=a", columns: ["name", "phone"] }
    expect(await printTable(SOURCE, { ...ask, scope: "current_view" })).toMatchObject({
      count: 2,
      table: { filters: ["Batch a"], rows: [["SAMPLE ONE", "+255700000001"], ["SAMPLE TWO", "+255700000002"]] },
    })
    expect(await printTable(SOURCE, { ...ask, scope: "unfiltered" })).toMatchObject({ count: 3, table: { filters: [] } })
    expect(await printTable(SOURCE, { ...ask, scope: "current_view", list: "batch=nope" })).toMatchObject({ count: 3 })
  })

  it("is nothing for someone who can't open the page, or when it can't be read or recorded", async () => {
    signIn()
    const closed = await post()
    expect([closed.status, await closed.text()]).toEqual([403, "Your role can’t see contacts."])
    expect(mocks.read).not.toHaveBeenCalled()

    signIn("leads.view")
    mocks.read.mockResolvedValueOnce({ ok: false, error: "unavailable" })
    const unread = await post()
    expect([unread.status, await unread.text()]).toEqual([503, "The contacts could not be read. Try again in a moment."])
    expect(mocks.record).not.toHaveBeenCalled()

    mocks.record.mockResolvedValue({ ok: false, error: "unavailable" })
    expect((await post()).status).toBe(503)
    expect(await printTable(SOURCE, { year: "", scope: "full", list: "", columns: ALL })).toEqual({ ok: false, message: "The contacts could not be read. Try again in a moment." })
  })

  it("is refused when the ask isn't the sheet's own shape", async () => {
    expect((await post({ output: "docx" })).status).toBe(400)
    expect((await post({ scope: "all" })).status).toBe(400)
    for (const ask of [null, { year: "", scope: "full", list: "" }, { year: 2027, scope: "full", list: "", columns: ALL }])
      expect(await printTable(SOURCE, ask as never)).toMatchObject({ ok: false, message: "This could not be read. Reload the page and try again." })
    expect(mocks.record).not.toHaveBeenCalled()
  })
})
