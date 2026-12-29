// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), ends: vi.fn(), save: vi.fn(), check: vi.fn(), read: vi.fn() }))
vi.mock("next/navigation", () => {
  const router = { refresh: mocks.refresh, replace: vi.fn(), push: vi.fn() }
  return { useRouter: () => router, useSearchParams: () => new URLSearchParams("sort=gender&dir=asc") }
})
// Loaded at once, so a test needn't wait for the chunk.
vi.mock("next/dynamic", async () => {
  const mode = await import("@/app/staff/_table/table-edit-mode")
  return { default: (load: () => unknown) => (String(load).includes("table-edit-mode") ? mode.default : () => null) }
})
vi.mock("@/app/staff/enrollments/edit-actions", () => ({ readEnrolmentEnds: mocks.ends, saveEnrollmentTable: mocks.save }))
vi.mock("@/app/staff/student-cells/read-actions", () => ({ readSaveCheck: mocks.check, readNameDetails: vi.fn() }))
vi.mock("@/app/staff/enrollments/file-actions", () => ({ printEnrollments: vi.fn(), readEnrollmentsFile: mocks.read }))
vi.mock("@/app/staff/enrollments/sheet-actions", () => ({ loadEnrollmentSheet: vi.fn() }))

import { seenRows } from "@/app/staff/_table/seen-rows"
import { boardRows, enrollmentsTable } from "@/app/staff/enrollments/board"
import { EnrollmentsBoard } from "@/app/staff/enrollments/enrollments-board"
import { enrolmentAsk } from "@/app/staff/enrollments/enrolment-end"
import { IMPORT_COLUMNS } from "@/app/staff/enrollments/import-plan"
import type { Permission } from "@/lib/permissions"
import type { EnrollmentListItem } from "@/lib/services/enrollment-list"

// Edit mode on the Enrollments table (#827): a change that would end the
// enrolment turns red and holds Save back, and which columns are locked. The
// database's answer is stubbed; enrollments-edit.test.ts (integration) proves it.

vi.mock("server-only", () => ({}))

const student = (leadId: string, studentName: string, more: Partial<EnrollmentListItem> = {}): EnrollmentListItem => ({
  leadId,
  admissionNumber: "ADMSN-10001",
  studentName,
  className: "STD 2",
  dayOrBoarding: "Day",
  gender: "Boy",
  stream: "A",
  closure: null,
  imported: false,
  status: "Enrolled",
  since: "2026-10-01",
  money: null,
  ...more,
})
const STUDENTS = [student("a", "SAMPLE ONE"), student("b", "SAMPLE TWO", { status: "Holding a seat", admissionNumber: "ADMSN-10002" })]
const EDITOR: Permission[] = ["leads.view", "leads.edit", "school.primary"]

function page(permissions: Permission[] = EDITOR, students = STUDENTS) {
  const rows = seenRows(enrollmentsTable({ money: permissions.includes("payments.view"), streams: ["A"] }), { permissions }, boardRows(students))
  return (
    <EnrollmentsBoard year={2027} years={[{ year: 2027, count: 2 }]} rows={rows} streams={["A"]} hasSchedule today="2026-12-29" sees={["primary"]} permissions={permissions} savedRows={50} savedView={undefined} />
  )
}

const cell = (id: string, key: string) => document.querySelector<HTMLElement>(`tr[data-row="${id}"] [data-cell="${key}"]`)!
const pick = async (id: string, key: string, option: string) => {
  fireEvent.click(cell(id, key))
  const pop = await screen.findByRole("dialog")
  await act(async () => fireEvent.click(within(pop).getByRole("button", { name: option })))
}
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save changes" })
const CLASS_ENDS = "This class ends the enrolment. Change it on the record."
const BOARDING_ENDS = "Boarding ends the enrolment. Change it on the record."

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset()
  sessionStorage.clear()
  window.matchMedia = ((query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} })) as never
  mocks.check.mockResolvedValue([])
  mocks.ends.mockImplementation(async (asks: { className: string; dayOrBoarding: string }[]) =>
    asks.map(({ className, dayOrBoarding }) => [...(className === "STD 5" ? ["class"] : []), ...(dayOrBoarding === "Boarding" && className !== "KG 1" ? ["boarding"] : [])]),
  )
})
afterEach(cleanup)

describe("a change that would end the enrolment", () => {
  it("is red, and Save stays off until it is changed", async () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await waitFor(() => expect(cell("a", "class").textContent).toContain(CLASS_ENDS))
    expect(saveButton().disabled).toBe(true)
    await pick("a", "class", "STD 1")
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    expect(cell("a", "class").textContent).not.toContain(CLASS_ENDS)
  })

  it("is asked about again when picked again, since a payment may have been recorded", async () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await waitFor(() => expect(cell("a", "class").textContent).toContain(CLASS_ENDS))
    await pick("a", "class", "STD 1")
    // The Accountant records the rest of the fee.
    mocks.ends.mockImplementation(async (asks: unknown[]) => asks.map(() => []))
    await pick("a", "class", "STD 5")
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    expect(cell("a", "class").textContent).not.toContain(CLASS_ENDS)
  })

  it("keeps the newest answer when an older one comes late", async () => {
    let late: (ends: string[][]) => void = () => {}
    mocks.ends.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await pick("a", "class", "STD 1")
    mocks.ends.mockImplementation(async (asks: unknown[]) => asks.map(() => []))
    await pick("a", "class", "STD 5")
    await act(async () => late([["class"]]))
    expect(mocks.ends).toHaveBeenCalledTimes(3)
    expect(cell("a", "class").textContent).not.toContain(CLASS_ENDS)
    expect(saveButton().disabled).toBe(false)
  })

  it("is judged with the row's other change", async () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "boarding", "Boarding")
    await waitFor(() => expect(cell("a", "boarding").textContent).toContain(BOARDING_ENDS))
    await pick("a", "class", "KG 1")
    await waitFor(() => expect(cell("a", "boarding").textContent).not.toContain(BOARDING_ENDS))
    expect(mocks.ends).toHaveBeenLastCalledWith([{ leadId: "a", className: "KG 1", dayOrBoarding: "Boarding" }])
    expect(saveButton().disabled).toBe(false)
  })

  it("found only as Save is pressed keeps the Save check shut and turns red", async () => {
    mocks.ends.mockResolvedValueOnce(null)
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await act(async () => fireEvent.click(saveButton()))
    await waitFor(() => expect(cell("a", "class").textContent).toContain(CLASS_ENDS))
    expect(screen.queryByRole("dialog", { name: /^Check your/ })).toBeNull()
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it("that can't be read is left to the save, which says why in the cell", async () => {
    mocks.ends.mockResolvedValue(null)
    mocks.save.mockResolvedValue({ ok: true, rows: [{ rowId: "a", status: "done", cells: [{ field: "class_name", outcome: "refused", code: "ends_enrolment" }], assigneeCleared: null }] })
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await act(async () => fireEvent.click(saveButton()))
    const check = await screen.findByRole("dialog", { name: "Check your 1 change" })
    await act(async () => fireEvent.click(within(check).getByRole("button", { name: "Save 1 change" })))
    await waitFor(() => expect(cell("a", "class").textContent).toContain(CLASS_ENDS))
    expect(saveButton().disabled).toBe(true)
  })

  it("is asked about again when the rows are read again", async () => {
    const { rerender } = render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await waitFor(() => expect(cell("a", "class").textContent).toContain(CLASS_ENDS))
    mocks.ends.mockImplementation(async (asks: unknown[]) => asks.map(() => []))
    await act(async () => rerender(page()))
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    expect(cell("a", "class").textContent).not.toContain(CLASS_ENDS)
  })

  // Class to STD 5 and Day to Boarding, sent before the page could ask, and refused as `codes` say.
  const refusedPair = async (codes: Record<string, unknown>[]) => {
    mocks.ends.mockResolvedValue(null)
    mocks.save.mockResolvedValue({ ok: true, rows: [{ rowId: "a", status: "done", cells: codes, assigneeCleared: null }] })
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("a", "class", "STD 5")
    await pick("a", "boarding", "Boarding")
    await act(async () => fireEvent.click(saveButton()))
    const check = await screen.findByRole("dialog", { name: "Check your 2 changes" })
    await act(async () => fireEvent.click(within(check).getByRole("button", { name: "Save 2 changes" })))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /^Check your/ })).toBeNull())
  }
  const refusal = (field: string, code: string) => ({ field, outcome: "refused", code })

  it("refused with the row's other change is judged again when that one is undone", async () => {
    await refusedPair([refusal("class_name", "ends_enrolment"), refusal("day_or_boarding", "ends_enrolment")])
    expect(cell("a", "class").textContent).toContain(CLASS_ENDS)
    expect(cell("a", "boarding").textContent).toContain(BOARDING_ENDS)
    expect(saveButton().disabled).toBe(true)
    // Only the two together end it.
    mocks.ends.mockImplementation(async (asks: { className: string; dayOrBoarding: string }[]) => asks.map((ask) => (ask.className === "STD 5" && ask.dayOrBoarding === "Boarding" ? ["class", "boarding"] : [])))
    await pick("a", "boarding", "Day")
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    expect(cell("a", "class").textContent).not.toContain(CLASS_ENDS)
    expect(mocks.ends).toHaveBeenLastCalledWith([{ leadId: "a", className: "STD 5", dayOrBoarding: "Day" }])
  })

  it("undone leaves the other cell's own refusal, such as one changed by a colleague", async () => {
    await refusedPair([refusal("class_name", "stale"), refusal("day_or_boarding", "ends_enrolment")])
    await pick("a", "boarding", "Day")
    expect(cell("a", "class").textContent).toContain("Someone else changed this.")
    expect(saveButton().disabled).toBe(true)
  })

  it("is judged with the saved value of a cell that won't be sent, as Save is pressed too", async () => {
    await refusedPair([refusal("class_name", "stale"), { field: "day_or_boarding", outcome: "refused", code: "invalid" }])
    // Boarding ends it with the saved STD 2, not with the STD 5 still in the refused cell. The first question gets no answer.
    mocks.ends.mockReset()
    mocks.ends.mockResolvedValueOnce(null)
    mocks.ends.mockImplementation(async (asks: { className: string; dayOrBoarding: string }[]) => asks.map((ask) => (ask.className === "STD 2" && ask.dayOrBoarding === "Boarding" ? ["boarding"] : [])))
    await pick("a", "boarding", "Boarding")
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    await act(async () => fireEvent.click(saveButton()))
    await waitFor(() => expect(cell("a", "boarding").textContent).toContain(BOARDING_ENDS))
    expect(screen.queryByRole("dialog", { name: /^Check your/ })).toBeNull()
    expect(saveButton().disabled).toBe(true)
    for (const [asks] of mocks.ends.mock.calls) expect(asks).toEqual([{ leadId: "a", className: "STD 2", dayOrBoarding: "Boarding" }])
  })

  it("isn't asked about for a student who only holds a seat, or for Gender", async () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    await pick("b", "class", "STD 5")
    await pick("a", "gender", "Girl")
    expect(saveButton().disabled).toBe(false)
    expect(mocks.ends).not.toHaveBeenCalled()
  })
})

it("asks with the row's own value for the cell not changed", () => {
  const [row] = boardRows(STUDENTS)
  expect(enrolmentAsk(row, { boarding: { from: "Day", to: "Boarding" } })).toEqual({ leadId: "a", className: "STD 2", dayOrBoarding: "Boarding" })
  expect(enrolmentAsk(row, undefined)).toBeNull()
})

describe("Import", () => {
  const more = async () => {
    fireEvent.click(screen.getByRole("button", { name: "More actions" }))
    const menu = await screen.findByRole("dialog", { name: "More actions" })
    return { menu, items: within(menu).getAllByRole("button").map((item) => item.textContent).filter((name) => name !== "Close") }
  }

  it("puts a file's many changes in the table with one question, those that end an enrolment red", async () => {
    const students = Array.from({ length: 40 }, (_, n) => student(`s${n}`, `SAMPLE ${n}`, { admissionNumber: `ADMSN-2${String(n).padStart(4, "0")}` }))
    mocks.read.mockResolvedValue({
      ok: true,
      rows: students.map(({ admissionNumber }, n) => ({ sheetRow: n + 2, cells: { ...Object.fromEntries(IMPORT_COLUMNS.map(({ key }) => [key, ""])), admission: admissionNumber, class: n % 2 ? "STD 5" : "STD 1" } })),
    })
    render(page(EDITOR, students))
    const { menu, items } = await more()
    expect(items).toEqual(["Import", "Export", "Print"])
    fireEvent.click(within(menu).getByRole("button", { name: "Import" }))
    const sheet = await screen.findByRole("dialog", { name: "Import students" })
    await act(async () => fireEvent.change(sheet.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "classes.csv")] } }))
    fireEvent.click(within(sheet).getByRole("button", { name: "Check the file" }))
    expect(sheet.textContent).toContain("40 changes in 40 rows")
    expect(mocks.ends).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Put the changes in the table" })))
    await waitFor(() => expect(cell("s1", "class").textContent).toContain(CLASS_ENDS))
    expect(screen.getAllByText(CLASS_ENDS)).toHaveLength(20)
    expect(cell("s0", "class").textContent).not.toContain(CLASS_ENDS)
    expect(saveButton().disabled).toBe(true)
    expect(mocks.ends).toHaveBeenCalledTimes(1)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it("isn't there without leads.edit", async () => {
    render(page(["leads.view", "payments.view", "school.primary"]))
    expect((await more()).items).toEqual(["Export", "Print"])
  })

  it("isn't there on a phone", async () => {
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} })) as never
    render(page())
    expect((await more()).items).toEqual(["Export", "Print"])
  })
})

describe("the columns no one changes here", () => {
  it("say why", () => {
    render(page([...EDITOR, "payments.view"]))
    fireEvent.click(screen.getByRole("button", { name: "Edit the table" }))
    const why = Object.fromEntries([...document.querySelectorAll<HTMLElement>("thead [data-col]")].map((head) => [head.dataset.col, head.querySelector(".kit-th-lock")?.getAttribute("title")]))
    expect(why).toEqual({
      status: "Follows the payments",
      since: "Follows the payments",
      stream: "Changed on the Seats page",
      fee: "Follows the class and the discount",
      discount: "Changed on the student’s page",
      paid: "Recorded by the Accountant",
      balance: "Follows the payments",
      next: "Follows the payments",
      due: "Set by the fee schedule",
    })
  })

  it("there is no pencil without leads.edit", () => {
    render(page(["leads.view", "payments.view", "school.primary"]))
    expect(screen.queryByRole("button", { name: "Edit the table" })).toBeNull()
  })
})
