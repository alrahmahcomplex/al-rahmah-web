import { describe, expect, it } from "vitest"

import type { RowDrafts } from "@/components/kit"
import type { ApplicantRow } from "@/app/staff/applicants/board"
import { assigneeEditor, blockedWhy, cellChanges, checkCell, mayEdit, needsReason, picksAssignee, refusalText, staffSeeing } from "@/app/staff/applicants/rules"
import type { RefusedCell } from "@/app/staff/student-cells/cells"

// The Applicants table's own edit rules (#821): Assignee, by staff id, and
// Follow-up, with a reason when it replaces an earlier date.

const TODAY = "2026-12-29"
const [ASHA, OTHER_ASHA, JUMA] = [1, 2, 3].map((n) => `5aff0000-0000-4000-8000-00000000000${n}`)
const STAFF = [
  { id: ASHA, name: "ASHA MUSA", classes: ["STD 1", "FORM 1"] as const },
  { id: OTHER_ASHA, name: "ASHA MUSA", classes: ["FORM 1"] as const },
].map((each) => ({ ...each, classes: [...each.classes] }))
const row = { className: "STD 1", assignee: { id: JUMA, name: "JUMA ALI" }, followUpOn: "2026-12-20", stepUnread: false, closed: null } as unknown as ApplicantRow
const check = (key: string, cells: Record<string, string | null>) => checkCell(row, key, (each) => cells[each] ?? (each === "class" ? row.className : null), { today: TODAY, staff: STAFF })
const refusal = (cell: Partial<RefusedCell>) => refusalText({ outcome: "refused", code: "stale", field: "assignee", ...cell } as RefusedCell, TODAY)

describe("who may change what", () => {
  const editable = (rights: Partial<Parameters<typeof mayEdit>[1]>) =>
    (["student", "class", "boarding", "gender", "assignee", "followup", "due", "status"] as const).filter((key) => mayEdit(key, { details: false, assignee: false, followUp: false, ...rights }))
  it("goes by each cell's own permission", () => {
    expect(editable({ details: true })).toEqual(["student", "class", "boarding", "gender"])
    expect(editable({ assignee: true })).toEqual(["assignee"])
    expect(editable({ followUp: true })).toEqual(["followup"])
  })
  it("keeps a closed applicant's Assignee and Follow-up, and a follow-up that couldn't be read", () => {
    const closed = { ...row, closed: { text: "Archived", declined: false } }
    expect(["assignee", "followup", "class"].map((key) => blockedWhy(key, closed))).toEqual([...Array(2).fill("This application is closed, so it can’t be changed."), null])
    expect(blockedWhy("followup", { ...row, stepUnread: true })).toMatch(/could not be worked out/)
    expect(["assignee", "followup"].map((key) => blockedWhy(key, row))).toEqual([null, null])
  })
})

describe("Assignee", () => {
  it("offers the staff who see the class, and turns red when the class moves out of their sight", () => {
    expect(staffSeeing(STAFF, "STD 1").map(({ id }) => id)).toEqual([ASHA])
    expect(staffSeeing(STAFF, "FORM 1").map(({ id }) => id)).toEqual([ASHA, OTHER_ASHA])
    expect(check("assignee", { assignee: OTHER_ASHA, class: "FORM 1" })).toBeNull()
    expect(check("assignee", { assignee: OTHER_ASHA })).toBe("You can assign only the staff your role manages.")
    // Untouched, or emptied, is never wrong: the saved one may be someone the person doesn't manage.
    expect(check("assignee", { assignee: JUMA })).toBeNull()
    expect(check("assignee", { assignee: null })).toBeNull()
  })
  it("holds the id and says the name, so two people of one name stay apart", () => {
    const { value, words } = assigneeEditor(STAFF)
    expect(value(row)).toBe(JUMA)
    expect([JUMA, OTHER_ASHA, null].map((id) => words!(row, id))).toEqual(["JUMA ALI", "ASHA MUSA", "Not assigned"])
  })
  it("stands in for the one a Class change removes only when someone is picked", () => {
    expect(picksAssignee({ assignee: { from: JUMA, to: ASHA } })).toBe(true)
    expect(picksAssignee({ assignee: { from: JUMA, to: null } })).toBe(false)
    expect(picksAssignee({})).toBe(false)
  })
})

describe("Follow-up", () => {
  it("takes today to a year ahead, and leaves an overdue date alone until it is changed", () => {
    expect(["2026-12-29", "2027-12-29", "2026-12-20"].map((day) => check("followup", { followup: day }))).toEqual([null, null, null])
    expect(["2026-12-28", "2027-12-30"].map((day) => check("followup", { followup: day }))).toEqual(Array(2).fill("Pick a date from today to one year ahead."))
  })
  it("asks for a reason only when it replaces a date, and sends it only then", () => {
    const first: RowDrafts = { followup: { from: null, to: "2027-01-04" }, class: { from: "STD 1", to: "STD 2" } }
    const moved: RowDrafts = { followup: { from: "2026-12-20", to: "2027-01-04" }, assignee: { from: JUMA, to: null } }
    expect([needsReason("followup", first), needsReason("followup", moved), needsReason("assignee", moved)]).toEqual([false, true, false])
    expect(cellChanges(first, "Moved.")).toEqual([
      { field: "follow_up_on", from: null, to: "2027-01-04" },
      { field: "class_name", from: "STD 1", to: "STD 2" },
    ])
    expect(cellChanges(moved, "Moved.")).toEqual([
      { field: "follow_up_on", from: "2026-12-20", to: "2027-01-04", reason: "Moved." },
      { field: "assignee", from: JUMA, to: null },
    ])
  })
})

it("says a refusal in the app's own words", () => {
  const changedBy = { staffName: "Asha Musa", changedAt: "2026-12-29T07:42:00Z" }
  expect(refusal({ now: "JUMA ALI", changedBy })).toBe("ASHA M. changed this at 10:42. It now says JUMA ALI.")
  expect(refusal({ now: null, changedBy })).toContain("It now says Not assigned.")
  expect(refusal({ field: "follow_up_on", now: "2027-01-04" })).toMatch(/It now says .*Jan.*\./)
  expect(refusal({ code: "invalid", reason: "not_assignable" })).toBe("You can assign only the staff your role manages.")
  expect(refusal({ field: "follow_up_on", code: "invalid", reason: "reason" })).toBe("Give a reason of 3 to 500 characters.")
})
