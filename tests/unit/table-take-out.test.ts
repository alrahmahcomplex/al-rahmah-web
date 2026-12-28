import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ staff: vi.fn(), record: vi.fn(), read: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: async () => mocks.staff() }))
vi.mock("@/lib/services/staff-auth", () => ({ getStaffUser: async () => ({ ok: true, data: mocks.staff() }) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: mocks.record }))

import { exportTable, printTable, type TableSource } from "@/app/staff/_table/take-out"
import type { Permission } from "@/lib/permissions"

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

describe("a column that needs a permission to be taken out", () => {
  it.each(["current_view", "unfiltered", "full"])("goes out with %s only for someone who holds it, whatever the browser asked for", async (scope) => {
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

  it("is refused when it is all that was asked for", async () => {
    signIn("leads.view")
    expect((await post({ columns: ["phone"] })).status).toBe(400)
    expect(mocks.record).not.toHaveBeenCalled()
  })
})

describe("what leaves", () => {
  it("is named without a year on a page that has none, and recorded as it went", async () => {
    const answer = await post({ list: "status=Active&sort=paid&dir=desc" })
    expect(answer.headers.get("Content-Disposition")).toBe('attachment; filename="contacts.csv"')
    expect(answer.headers.get("Cache-Control")).toBe("no-store")
    expect(await linesOf(answer)).toEqual(["Name,Phone,Paid,Status", "SAMPLE THREE,,7000,Active", expect.stringContaining("SAMPLE ONE")])
    expect(mocks.record.mock.lastCall?.[1]).toEqual({ kind: "interviews", columns: ALL, rowCount: 2, output: "csv", enrollmentYear: null, scope: "current_view" })
    expect(await printTable(SOURCE, { year: "", scope: "full", list: "", columns: ALL })).toMatchObject({ table: { title: "Contacts", school: "Al-Rahmah Pre & Primary School", nouns: ["contact", "contacts"] } })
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
