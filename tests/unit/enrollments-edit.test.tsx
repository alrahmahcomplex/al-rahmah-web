// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), ends: vi.fn(), save: vi.fn(), check: vi.fn() }))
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
vi.mock("@/app/staff/enrollments/file-actions", () => ({ printEnrollments: vi.fn() }))
vi.mock("@/app/staff/enrollments/sheet-actions", () => ({ loadEnrollmentSheet: vi.fn() }))

import { seenRows } from "@/app/staff/_table/seen-rows"
import { boardRows, enrollmentsTable } from "@/app/staff/enrollments/board"
import { EnrollmentsBoard } from "@/app/staff/enrollments/enrollments-board"
import { enrolmentAsk } from "@/app/staff/enrollments/enrolment-end"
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
const STUDENTS = [student("a", "SAMPLE ONE"), student("b", "SAMPLE TWO", { status: "Holding a seat" })]
const EDITOR: Permission[] = ["leads.view", "leads.edit", "school.primary"]

function page(permissions: Permission[] = EDITOR) {
  const rows = seenRows(enrollmentsTable({ money: permissions.includes("payments.view"), streams: ["A"] }), { permissions }, boardRows(STUDENTS))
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
