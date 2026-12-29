import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  staff: vi.fn(),
  record: vi.fn(),
  year: vi.fn(),
  linked: vi.fn(),
  siblings: vi.fn(),
  facts: vi.fn(),
  batch: vi.fn(),
  full: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: async () => mocks.staff() }))
vi.mock("@/lib/services/staff-auth", () => ({ getStaffUser: async () => ({ ok: true, data: mocks.staff() }) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: mocks.record }))
vi.mock("@/lib/services/applicant-list", () => ({ listYearApplicants: mocks.year, listLinkedApplicants: mocks.linked, listSiblingFollowUpIds: mocks.siblings }))
vi.mock("@/lib/services/applicant-assignees", () => {
  const assigned = async () => ({ ok: true, data: new Map([[idOf(1), { id: STAFF, name: "TEST ADMISSIONS" }]]) })
  return { listYearAssignees: assigned, listAssigneesOf: assigned }
})
vi.mock("@/lib/services/lead-next-steps", () => ({ NEXT_STEP_INPUTS_PER_REQUEST: 2, listNextStepFacts: mocks.facts }))
vi.mock("@/lib/services/student-import", () => ({ getStudentImport: mocks.batch }))
vi.mock("@/lib/services/student-export", async (original) => ({ ...(await original<typeof import("@/lib/services/student-export")>()), exportStudents: mocks.full }))

import { exportTable, printTable } from "@/app/staff/_table/take-out"
import { seenRows } from "@/app/staff/_table/seen-rows"
import { readApplicantRows } from "@/app/staff/applicants/applicant-rows"
import { tableColumns } from "@/app/staff/applicants/applicants-board"
import { APPLICANT_COLUMNS, APPLICANTS_TABLE, applicantsHref, applicantsTable, draftsKey, dueOf, isLinkList, movedAddress, oldAssignees, type ApplicantRow } from "@/app/staff/applicants/board"
import { POST as exportFull } from "@/app/staff/applicants/export/full/route"
import { applicantsBackHref, recordFromApplicants } from "@/app/staff/applicants/record-link"
import { APPLICANTS_SOURCE } from "@/app/staff/applicants/table-source"
import { searchTerms } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { EXPORT_COLUMNS } from "@/lib/services/student-export"
import type { ApplicantListItem } from "@/lib/services/applicant-list"
import { shownColumns } from "@/lib/table-board"
import { filtersOnWords, parseTableState, passes, seenTable, sortRows, tableQuery } from "@/lib/table-page"

// The Applicants list on the standard table (#819): the lists its addresses
// open, old and new, the Due column on the school's day, who sees a parent,
// and what Export, Print and Export full data take.

const STAFF = "5aff0000-0000-4000-8000-000000000001"
const GONE = "5aff0000-0000-4000-8000-00000000000f"
const BATCH = "b0000000-0000-4000-8000-000000000001"
const idOf = (n: number) => `1ead0000-0000-4000-8000-00000000000${n}`

const applicant = (n: number, change: Partial<ApplicantListItem> = {}): ApplicantListItem => ({
  id: idOf(n),
  admissionNumber: `ADMSN-9000${n}`,
  studentName: `SAMPLE ${n}`,
  className: "STD 1",
  dayOrBoarding: "Day",
  gender: null,
  status: "Applied",
  closure: null,
  closed: false,
  createdAt: `2026-12-0${n}T08:00:00Z`,
  referralCode: null,
  importBatchId: null,
  returningFamily: false,
  initiallyDeclined: false,
  parent: { name: `Parent ${n}`, phone: `+25570000000${n}`, whatsapp: null },
  ...change,
})
const APPLICANTS = [
  applicant(1, { studentName: "ASHA SAMPLE", className: "FORM 1", gender: "Girl", referralCode: "SMP-001", importBatchId: BATCH }),
  applicant(2, { status: "Visited", dayOrBoarding: "Boarding", parent: { name: "Parent 2", phone: "+255700000002", whatsapp: "+255711111112" } }),
  applicant(3, { status: "Visited", closure: "Archived", closed: true }),
  applicant(4, { status: "Declined", closed: true }),
  applicant(5, { status: "Declined", closure: "Archived", closed: true, importBatchId: BATCH }),
  applicant(6),
]
// The day in Tanzania is 2026-12-29, though in UTC it is still the 28th.
const NOW = new Date("2026-12-28T21:30:00Z")
const FOLLOW_UPS: Record<string, string> = { [idOf(1)]: "2026-12-28", [idOf(2)]: "2026-12-29", [idOf(6)]: "2026-12-30" }

const factsOf = (ids: readonly string[]) => ({
  ok: true,
  data: new Map(
    ids.map((id) => [
      id,
      { status: "Applied", closure: null, interview: null, registration: null, enrolWithoutRetake: false, release: null, fee: null, followUps: { dueOn: FOLLOW_UPS[id] ?? null, needsDate: false } },
    ]),
  ),
})
const signIn = (...permissions: Permission[]) => mocks.staff.mockReturnValue({ id: STAFF, name: "Test Manager", superAdmin: false, permissions: ["school.primary", "school.secondary", ...permissions] })
const viewer = (...permissions: Permission[]) => ({ permissions })
const readRows = async (permissions: Permission[], wanted: Partial<Parameters<typeof readApplicantRows>[2]> = {}) => {
  const read = await readApplicantRows({} as never, viewer(...permissions), { year: 2027, ...wanted })
  if (!read.ok) throw new Error(read.error)
  return read.data
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] })
  // As the service does: the parents only when they are asked for.
  const list = (rows: readonly ApplicantListItem[]) => (options?: { parents?: boolean }) => ({ ok: true, data: rows.map((row) => ({ ...row, parent: options?.parents ? row.parent : null })) })
  mocks.record.mockReset().mockResolvedValue({ ok: true, data: null })
  mocks.year.mockReset().mockImplementation(async (_, __, options) => list(APPLICANTS)(options))
  mocks.linked.mockReset().mockImplementation(async (_, named: { importBatchId?: string; leadIds?: string[] }, options) =>
    // One of an import's applicants is in another year, so only the link's list holds it.
    list(named.importBatchId ? [...APPLICANTS.filter((row) => row.importBatchId === named.importBatchId), applicant(7, { importBatchId: BATCH })] : APPLICANTS.filter((row) => named.leadIds!.includes(row.id)))(options),
  )
  mocks.siblings.mockReset().mockResolvedValue({ ok: true, data: [idOf(2), idOf(3)] })
  mocks.facts.mockReset().mockImplementation(async (_, ids: string[]) => factsOf(ids))
  mocks.batch.mockReset().mockResolvedValue({ ok: true, data: { fileName: "sample.csv", importedAt: "2026-12-01T08:00:00Z", importedBy: "Test Manager" } })
  mocks.full.mockReset().mockResolvedValue({ ok: true, data: { columns: ["admission_number"], rows: [["ADMSN-90001"]], rowCount: 1 } })
  signIn("leads.view", "leads.export")
})
afterEach(() => vi.useRealTimers())

const stateOf = (address: string) => parseTableState(APPLICANTS_TABLE, new URLSearchParams(address))
const listed = (address: string, rows: readonly ApplicantRow[]) => {
  const state = stateOf(address)
  return sortRows(
    APPLICANTS_TABLE,
    rows.filter((row) => passes(APPLICANTS_TABLE, row, state, searchTerms(state.q))),
    state.sort,
  ).map((row) => Number(row.id.slice(-1)))
}

describe("the columns", () => {
  it("stand in the owner's order, five of them hidden at first", () => {
    expect(APPLICANT_COLUMNS.map(({ label }) => label)).toEqual([
      "Applied", "Student", "Admission Number", "Class", "Day or boarding", "Gender", "Parent", "Parent mobile", "WhatsApp",
      "Status", "Referral", "Next step", "Follow-up", "Due", "Assignee",
    ])
    const start = shownColumns(APPLICANT_COLUMNS, new Set(APPLICANT_COLUMNS.filter((column) => column.hidden).map(({ key }) => key)), { filters: {}, sort: null })
    expect(start).toEqual(["applied", "student", "class", "boarding", "status", "referral", "next", "followup", "due", "assignee"])
  })
})

describe("Due", () => {
  it("is worked out on the school's day, not the server's", async () => {
    const { rows } = await readRows(["leads.view"])
    expect(rows.map((row) => row.due)).toEqual(["Overdue", "Today", null, null, null, "Later"])
    expect([dueOf("2026-12-29", "2026-12-29"), dueOf(null, "2026-12-29")]).toEqual(["Today", null])
  })
})

describe("the addresses", () => {
  it.each<[string, number[]]>([
    ["", [6, 5, 4, 3, 2, 1]],
    ["due-is=overdue", [1]],
    ["due-is=today,later", [6, 2]],
    ["due-is=none", [5, 4, 3]],
    ["sort=due-is&dir=asc", [1, 2, 6, 5, 4, 3]],
    // A closed applicant's status is how it closed; an older link's `status` keeps the one it closed from.
    ["state=visited", [2]],
    ["state=archived", [3]],
    ["state=declined,declined-and-archived", [5, 4]],
    ["status=visited", [3, 2]],
    ["status=visited&state=archived", [3]],
    ["status=declined&db=day", [5, 4]],
    ["status=nonsense", [6, 5, 4, 3, 2, 1]],
    ["gender=Girl", [1]],
    ["gender=none", [6, 5, 4, 3, 2]],
    ["class=FORM 1", [1]],
    ["db=boarding", [2]],
    // The follow-up's date and one day of applications, as older links wrote them.
    ["due=2026-12-29", [2]],
    ["due=2026-12-28..2026-12-29&due-is=overdue", [1]],
    ["date=2026-12-03", [3]],
    ["student=ASHA+SAMPLE", [1]],
    ["referral=", [6, 5, 4, 3, 2]],
    ["next=", [5, 4, 3]],
    ["assignee=TEST+ADMISSIONS", [1]],
    ["assignee=", [6, 5, 4, 3, 2]],
    ["parent-mobile=%2B255 700 000 002", [2]],
    ["whatsapp=%2B255 711 111 112", [2]],
    [`import=${BATCH.toUpperCase()}`, [5, 1]],
    ["import=nope&sibling=nope", [6, 5, 4, 3, 2, 1]],
    ["q=90001", [1]],
    ["q=asha", [1]],
    ["sort=name&dir=desc", [6, 5, 4, 3, 2, 1]],
    ["sort=applied&dir=asc", [1, 2, 3, 4, 5, 6]],
    ["sort=followup&dir=asc", [1, 2, 6, 5, 4, 3]],
  ])("%s lists %j", async (address, ids) => expect(listed(address, (await readRows(["leads.view", "leads.export"])).rows)).toEqual(ids))

  it("never searches a parent's name or number, whoever looks", async () => {
    const { rows } = await readRows(["leads.view", "leads.export"])
    for (const q of ["parent", "0700000002", "255700000002", "711111112"]) expect(listed(`q=${q}`, rows)).toEqual([])
  })

  it("write themselves back the same", () => {
    const address = `date=2026-12-01..2026-12-03&class=STD+1&db=day&state=visited%2Carchived&due=2026-12-29&due-is=overdue%2Ctoday&assignee=&sort=name&dir=asc&import=${BATCH}&status=visited`
    expect(tableQuery(APPLICANTS_TABLE, stateOf(address)).toString()).toBe(new URLSearchParams(address).toString())
    expect(applicantsHref(2027, stateOf(address))).toContain("/staff/applicants?year=2027&date=")
    expect(applicantsHref(null, { own: { sibling: "missing" } })).toBe("/staff/applicants?sibling=missing")
    expect(applicantsHref(null, { own: { import: BATCH } })).toBe(`/staff/applicants?import=${BATCH}`)
    expect(applicantsHref(null, { q: "asha" })).toBe("/staff/applicants?q=asha")
  })

  it("are kept by the full record, for its way back", () => {
    const list = "/staff/applicants?year=2027&due-is=overdue&sibling=missing&status=visited&rows=25"
    const from = new URL(recordFromApplicants(idOf(1), list), "https://staff.example").searchParams.get("from")!
    expect(new URLSearchParams(applicantsBackHref(from)!.split("?")[1])).toEqual(new URLSearchParams(list.split("?")[1]))
    expect(applicantsBackHref("interviews:year=2027")).toBeNull()
  })

  describe("saved before the standard table", () => {
    const names = new Map([[STAFF, "TEST ADMISSIONS"]])
    const moved = (query: string, permissions: Permission[] = ["leads.view", "payments.view"]) => movedAddress(new URLSearchParams(query), permissions, names)

    it.each([
      ["a staff id becomes their name", `assignee=${STAFF}`, "assignee=TEST+ADMISSIONS"],
      ["with those not assigned", `year=2027&assignee=none,${STAFF.toUpperCase()}`, "year=2027&assignee=&assignee=TEST+ADMISSIONS"],
      ["not assigned alone", "assignee=none&status=visited", "status=visited&assignee="],
      ["someone assigned to no one adds nobody", `assignee=${GONE},none`, "assignee="],
      ["and alone keeps the list empty, as it was", `assignee=${GONE}`, "assignee-none=1"],
    ])("%s", (_, old, query) => {
      expect(moved(old)).toBe(`/staff/applicants?${query}`)
      // Once sent on, it isn't sent on again.
      expect(moved(query)).toBeNull()
    })

    it("reads only an older assignee filter as ids", () => {
      expect(oldAssignees(new URLSearchParams("assignee=TEST+ADMISSIONS"))).toBeNull()
      expect(oldAssignees(new URLSearchParams("assignee="))).toBeNull()
      expect(oldAssignees(new URLSearchParams("assignee=none&assignee=TEST+ADMISSIONS"))).toBeNull()
    })

    it("a fee count's list goes for someone without payments.view, and only that", () => {
      for (const kind of ["kept_ten", "no_full", "fee_edit_needed"]) {
        expect(moved(`sibling=${kind}&db=day`, ["leads.view"])).toBe("/staff/applicants?db=day")
        expect(moved(`sibling=${kind}`)).toBeNull()
      }
      for (const kind of ["missing", "not_known"]) expect(moved(`sibling=${kind}`, ["leads.view"])).toBeNull()
    })
  })
})

describe("Filtered by", () => {
  const words = async (address: string, permissions: Permission[] = ["leads.view", "leads.export"]) => {
    const table = seenTable(APPLICANTS_TABLE, permissions)
    const { rows } = await readRows(permissions)
    const state = parseTableState(table, new URLSearchParams(address))
    return filtersOnWords(table, table.columns.map(({ key }) => key), rows, state, [], {})
  }
  it("says each list a link opens and each filter in words", async () => {
    expect(await words("sibling=missing&status=visited,applied")).toEqual(["Previous school missing", "Applied, Visited"])
    expect(await words("due-is=overdue,none")).toEqual([expect.stringMatching(/^Due: .*Overdue/)])
    expect(await words("assignee=")).toEqual(["Assignee: Not assigned"])
    expect(await words("next=")).toEqual(["Next step: No next step"])
  })
  it("an empty cell's words name its row in the column's filter, and the list and the line it gives", async () => {
    mocks.year.mockResolvedValue({ ok: true, data: [...APPLICANTS, applicant(8, { status: "Declined", closed: true, parent: null })] })
    const { rows } = await readRows(["leads.view", "leads.export"])
    const empty = rows.find((row) => row.id === idOf(8))!
    const columns = tableColumns([], "2026-12-29", { rights: { details: false, assignee: false, followUp: false }, sees: [], staff: [], openName: () => {} }).filter((column) => column.type === "text" && column.value(empty) === null)
    expect(columns.map(({ label }) => label)).toEqual(["Parent", "Parent mobile", "WhatsApp", "Referral", "Next step", "Assignee"])
    for (const column of columns) {
      const drawn = column.cell ? renderToStaticMarkup(createElement("p", null, column.cell(empty, ""))).replace(/<[^>]+>/g, "") : column.noneLabel
      // The tick-box list calls the row noneOption, or noneLabel without one.
      expect(column.noneOption ?? column.noneLabel).toBe(drawn)
      const address = `${column.param ?? column.key}=`
      expect(tableQuery(APPLICANTS_TABLE, stateOf(address)).toString()).toBe(address)
      expect(listed(address, rows)).toEqual(rows.filter((row) => column.value(row) === null).map((row) => Number(row.id.slice(-1))).sort((a, b) => b - a))
      expect(await words(address)).toEqual([`${column.label}: ${drawn}`])
    }
  })
  it("never carries a parent to someone who can't see one", async () => {
    expect(await words("parent=PARENT+2")).toEqual(["Parent: PARENT 2"])
    expect(await words("parent=PARENT+2&parent-mobile=%2B255 700 000 002&whatsapp=x&sort=parent&dir=asc", ["leads.view"])).toEqual([])
  })
})

describe("a parent's details", () => {
  it("are read only for staff with leads.export, and reach no one else's browser", async () => {
    const without = await readRows(["leads.view"])
    expect(mocks.year.mock.lastCall![2]).toMatchObject({ parents: false })
    expect(JSON.stringify(without.rows)).not.toMatch(/"PARENT \d|\+2557/)
    const all = await readRows(["leads.view", "leads.export"])
    expect(mocks.year.mock.lastCall![2]).toMatchObject({ parents: true })
    expect(all.rows[1]).toMatchObject({ parent: "PARENT 2", parentMobile: "+255700000002", whatsapp: "+255711111112" })
    // Even rows that hold them lose them on the way out.
    expect(JSON.stringify(seenRows(APPLICANTS_TABLE, viewer("leads.view"), all.rows))).not.toMatch(/"PARENT \d|\+2557/)
  })
  it("have a saved view of their own, so one person's doesn't drop another's columns", () => {
    expect([applicantsTable(["leads.export"]).viewKey, applicantsTable([]).viewKey]).toEqual([undefined, "applicants-plain"])
  })
})

describe("Export and Print", () => {
  const KEYS = APPLICANT_COLUMNS.map(({ key }) => key)
  const PLAIN = KEYS.filter((key) => !["parent", "parent_mobile", "whatsapp"].includes(key))
  const post = async (scope: string, list = "", columns: string[] = KEYS) => {
    const body = new URLSearchParams([["year", "2027"], ["scope", scope], ["output", "csv"], ["list", list], ...columns.map((key) => ["col", key])])
    const answer = await exportTable(APPLICANTS_SOURCE, new Request("https://staff.example/export", { method: "POST", body }))
    return { status: answer.status, lines: (await answer.text()).replace("\ufeff", "").trim().split(/\r?\n/) }
  }
  const print = (scope: string, list = "", columns: string[] = PLAIN) => printTable(APPLICANTS_SOURCE, { year: "2027", scope, list, columns })

  it("say Due, and a closed applicant's status, as the screen does", async () => {
    const { lines } = await post("current_view", "due-is=overdue", ["student", "status", "followup", "due"])
    expect(lines).toEqual(["Student,Status,Follow-up,Due", expect.stringMatching(/^ASHA SAMPLE,Applied,.*28.*,Overdue$/)])
    expect(await print("current_view", "state=declined-and-archived", ["student", "status", "due"])).toMatchObject({ table: { title: "Applicants · 2027", rows: [["SAMPLE 5", "Declined and Archived", "None"]] } })
  })

  it.each(["current_view", "unfiltered", "full"])("%s holds no parent without leads.export, whatever is asked for", async (scope) => {
    expect((await post(scope)).lines[2]).toContain("PARENT")
    signIn("leads.view")
    const list = "parent=PARENT+2&sort=parent&dir=asc"
    const { lines } = await post(scope, list, PLAIN)
    expect(lines).toHaveLength(7)
    expect(lines.join()).not.toMatch(/PARENT|2557|700 000/)
    expect(JSON.stringify(await print(scope, list))).not.toMatch(/PARENT|2557|700 000/)
    expect(mocks.record.mock.lastCall![1]).toMatchObject({ kind: "applicants", enrollmentYear: 2027, columns: PLAIN })
    mocks.record.mockClear()
    for (const key of ["parent", "parent_mobile", "whatsapp"]) expect((await post(scope, "", ["student", key])).status).toBe(400)
    expect(mocks.record).not.toHaveBeenCalled()
  })

  it("on a list a link opened: Current view takes that list, whatever its years, and the other two the whole year", async () => {
    expect((await post("current_view", `import=${BATCH}`, ["student"])).lines).toEqual(["Student", "SAMPLE 7", "SAMPLE 5", "ASHA SAMPLE"])
    expect(await print("current_view", `import=${BATCH}`)).toMatchObject({ count: 3, table: { filters: [expect.stringMatching(/^Applicants created by the import of sample\.csv on .+ by Test Manager$/)] } })
    for (const scope of ["unfiltered", "full"]) expect(await print(scope, `import=${BATCH}`)).toMatchObject({ count: 6 })
    expect(await print("current_view", "sibling=missing")).toMatchObject({ count: 2, table: { filters: ["Previous school missing"] } })
    expect(isLinkList({ status: "visited" })).toBe(false)
  })

  it("keeps the changes made in edit mode apart from the year's, and from another link's list", () => {
    const keys = [draftsKey(2027, {}), draftsKey(2028, {}), draftsKey(2027, { import: BATCH }), draftsKey(2027, { sibling: "missing" }), draftsKey(2027, { sibling: "not_known" })]
    expect(new Set(keys).size).toBe(keys.length)
    // The status an older link names only narrows the year's rows, and a link's list is the same whatever year box it shows.
    expect(draftsKey(2027, { status: "visited" })).toBe(draftsKey(2027, {}))
    expect(draftsKey(2028, { import: BATCH })).toBe(draftsKey(2027, { import: BATCH }))
  })

  it("a fee count's list never leaves for someone without payments.view", async () => {
    expect((await post("current_view", "sibling=kept_ten")).status).toBe(503)
    expect(mocks.siblings).not.toHaveBeenCalled()
    expect(mocks.record).not.toHaveBeenCalled()
    signIn("leads.view", "leads.export", "payments.view")
    expect((await post("current_view", "sibling=kept_ten")).lines).toHaveLength(3)
  })

  it("nothing leaves when a next step could not be read, and the page is told", async () => {
    mocks.facts.mockImplementation(async (_, ids: string[]) => (ids.includes(idOf(1)) ? { ok: false, error: "unavailable" } : factsOf(ids)))
    const { rows, stepsRead } = await readRows(["leads.view"])
    expect(stepsRead).toBe(false)
    // Only the ones not read are marked: a closed applicant really has no next step.
    expect(rows.filter((row) => row.stepUnread).map((row) => row.id)).toEqual([idOf(1), idOf(2)])
    expect((await post("full")).status).toBe(503)
    expect(mocks.record).not.toHaveBeenCalled()
  })

  it("is refused without leads.view or a school", async () => {
    signIn("leads.export")
    expect((await post("full")).status).toBe(403)
    mocks.staff.mockReturnValue({ id: STAFF, name: "Test", superAdmin: false, permissions: ["leads.view"] })
    expect((await post("full", "", ["student"])).status).toBe(403)
  })
})

describe("Export full data", () => {
  const post = async (fields: Record<string, string>) => {
    const answer = await exportFull(new Request("https://staff.example/full", { method: "POST", body: new URLSearchParams(fields) }) as never)
    return { status: answer.status, name: answer.headers.get("Content-Disposition"), text: await answer.text() }
  }

  it("is refused for everyone but the Super Admin, before the database is asked", async () => {
    signIn("leads.view", "leads.export", "payments.view", "audit.view")
    expect(await post({ scope: "all" })).toMatchObject({ status: 403, name: null })
    expect(mocks.full).not.toHaveBeenCalled()
  })

  it("gives the Super Admin every column, for a year, everyone or the list shown", async () => {
    mocks.staff.mockReturnValue({ id: STAFF, name: "Test Owner", superAdmin: true, permissions: ["leads.view"] })
    const all = EXPORT_COLUMNS.map((column) => column.key)
    expect(await post({ scope: "shown", ids: `${idOf(2)},${idOf(1)}` })).toMatchObject({ status: 200, name: 'attachment; filename="students-full-2026-12-29.csv"' })
    expect(mocks.full).toHaveBeenLastCalledWith(expect.anything(), { leadIds: [idOf(2), idOf(1)] }, all)
    await post({ scope: "year", year: "2027" })
    expect(mocks.full).toHaveBeenLastCalledWith(expect.anything(), { closure: "all", enrollmentYear: 2027 }, all)
    await post({ scope: "all", col: "student_name" })
    expect(mocks.full).toHaveBeenLastCalledWith(expect.anything(), { closure: "all" }, all)
    for (const bad of [{}, { scope: "year" }, { scope: "shown", ids: "" }, { scope: "shown", ids: `${idOf(1)},${idOf(1)}` }] as Record<string, string>[]) expect((await post(bad)).status).toBe(400)
    mocks.full.mockResolvedValue({ ok: false, error: { kind: "too-many", rowCount: 6000 } })
    expect(await post({ scope: "all" })).toMatchObject({ status: 413, text: expect.stringContaining("(6,000)") })
  })
})
