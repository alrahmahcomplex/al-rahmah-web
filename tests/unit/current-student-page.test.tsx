import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, test, vi } from "vitest"

const actions = vi.hoisted(() => ({
  addParent: vi.fn(),
  moveStudent: vi.fn(),
  removeStudent: vi.fn(),
  correctContact: vi.fn(),
}))
vi.mock("@/app/staff/applicants/[id]/current-student-actions", () => ({
  addParent: actions.addParent,
  moveStudent: actions.moveStudent,
  removeStudent: actions.removeStudent,
}))
vi.mock("@/app/staff/applicants/[id]/actions", () => ({ correctContact: actions.correctContact, correctStudent: vi.fn(), correctVisit: vi.fn() }))

import { CurrentStudentParent } from "@/app/staff/applicants/[id]/current-student-parent"
import { addParentOutcome, currentStudentOutcome } from "@/app/staff/applicants/[id]/current-student-outcome"
import { CurrentStudentActions } from "@/app/staff/applicants/[id]/current-student-sheets"
import { currentStudentTab, movedUpLine, seatChip } from "@/app/staff/applicants/[id]/current-student-words"
import { StreamSeatsView, type DeskDetail } from "@/app/staff/seats/[year]/[class]/[stream]/stream-view"
import type { SeatInfo } from "@/components/kit"
import type { Lead } from "@/lib/services/leads"

// The current student's page (#581, prototype Class Seat Map v24), with its
// Server Actions stubbed: what it says, who gets which button, what each
// button sends. Made-up names only.

const STUDENT: Lead = {
  id: "c1",
  admissionNumber: "ADMSN-48213",
  studentName: "YUSUF OMAR KHAMIS",
  className: "FORM 2",
  enrollmentYear: 2027,
  dayOrBoarding: "Day",
  gender: "Boy",
  status: "Interviewed",
  closure: null,
  visitDate: null,
  returningFamily: false,
  initiallyDeclined: false,
  currentStudent: true,
  contact: null,
}

const PARENT = { id: "p1", fullName: "OMAR KHAMIS SALIM", relationship: null, relationshipDescription: null, phone: "+255712555014", whatsapp: null }

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset()
})

describe("the words", () => {
  test("only Overview, School fee and Discounts; any other tab shows Overview", () => {
    expect(currentStudentTab("school-fee")).toBe("school-fee")
    expect(currentStudentTab("discounts")).toBe("discounts")
    expect(currentStudentTab("interview")).toBe("overview")
    expect(currentStudentTab("follow-ups")).toBe("overview")
  })

  test("where the student moved up from, with the stream when the file gave one", () => {
    expect(movedUpLine({ className: "FORM 1", label: "A" })).toBe("Moved up from FORM 1 A")
    expect(movedUpLine({ className: "STD 7", label: null })).toBe("Moved up from STD 7")
  })

  test("the seat chip follows the seat: Occupied until a payment, then Booked, Taken and Taken and locked; none without a desk", () => {
    const placed = { id: "s", className: "FORM 2" as const, label: "A", takes: "Boys" as const }
    expect(seatChip({ placed, priority: null })).toEqual({ label: "Occupied", tone: "wait" })
    expect(seatChip({ placed, priority: "Deposit" })).toEqual({ label: "Booked", tone: "ok" })
    expect(seatChip({ placed, priority: "First instalment" })).toEqual({ label: "Taken", tone: "taken" })
    expect(seatChip({ placed, priority: "Full" })).toEqual({ label: "Taken and locked", tone: "taken" })
    expect(seatChip({ placed: null, priority: null })).toBeNull()
  })

  test("a refused removal of a student who paid says only that they stay", () => {
    expect(currentStudentOutcome("has_payments")).toEqual({ status: "refused", message: "A student with a payment stays." })
    expect(addParentOutcome({ kind: "invalid", field: "phone" })).toMatchObject({ status: "refused", field: "phone" })
    expect(addParentOutcome({ kind: "invalid", field: "full_name" })).toMatchObject({ status: "refused", field: "contact_name" })
  })
})

describe("Parent or guardian", () => {
  test("the file had no parent: staff who may edit leads add one by name and number", async () => {
    actions.addParent.mockResolvedValue({ status: "saved" })
    render(<CurrentStudentParent lead={STUDENT} siblings={[]} canEdit />)
    expect(screen.getByText("No parent on file.")).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Add a parent" }))
    const form = screen.getByRole("form", { name: "Add a parent" })
    await userEvent.type(within(form).getByLabelText("Full name"), "Mzazi Mmoja")
    await userEvent.type(within(form).getByLabelText("Phone"), "0712 555 014")
    await userEvent.click(within(form).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Parent or guardian saved."))
    expect(actions.addParent).toHaveBeenCalledWith("c1", "Mzazi Mmoja", "0712 555 014")
  })

  test("a refused number stays in the form with its reason", async () => {
    actions.addParent.mockResolvedValue(addParentOutcome({ kind: "invalid", field: "phone" }))
    render(<CurrentStudentParent lead={STUDENT} siblings={[]} canEdit />)
    await userEvent.click(screen.getByRole("button", { name: "Add a parent" }))
    const form = screen.getByRole("form", { name: "Add a parent" })
    await userEvent.type(within(form).getByLabelText("Full name"), "Mzazi Mmoja")
    await userEvent.type(within(form).getByLabelText("Phone"), "12")
    await userEvent.click(within(form).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toContain("That phone number can't be read."))
  })

  test("the file had the parent: their name and phone, and Change opens the parent form with no relationship chosen", async () => {
    actions.correctContact.mockResolvedValue({ status: "saved" })
    render(<CurrentStudentParent lead={{ ...STUDENT, contact: PARENT }} siblings={[]} canEdit />)
    expect(screen.getByText("OMAR KHAMIS SALIM")).toBeTruthy()
    expect(screen.queryByText("Relationship")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Change" }))
    const form = screen.getByRole("form", { name: "Edit parent or guardian" })
    // No choice yet: the list shows its grey words.
    expect(within(form).getByRole("combobox", { name: "Relationship to the student" }).textContent).toContain("Relationship to the student")
    await userEvent.click(within(form).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(actions.correctContact).toHaveBeenCalled())
    // No relationship chosen: none is sent, and the database keeps it empty.
    expect(actions.correctContact.mock.calls[0][1]).toMatchObject({ fullName: "OMAR KHAMIS SALIM", relationship: undefined, phone: "+255712555014" })
  })

  test("staff who may not edit leads read the card with no button", () => {
    const { rerender } = render(<CurrentStudentParent lead={STUDENT} siblings={[]} canEdit={false} />)
    expect(screen.queryByRole("button")).toBeNull()
    rerender(<CurrentStudentParent lead={{ ...STUDENT, contact: PARENT }} siblings={[]} canEdit={false} />)
    expect(screen.queryByRole("button")).toBeNull()
  })
})

const BOTH = ["primary", "secondary"] as const

describe("Move to another class and Remove from 2027", () => {
  test("Remove asks first, then removes; a student with a payment stays", async () => {
    actions.removeStudent.mockResolvedValueOnce(currentStudentOutcome("has_payments"))
    render(<CurrentStudentActions leadId="c1" name="YUSUF OMAR KHAMIS" className="FORM 2" year={2027} opening={null} sees={BOTH} />)
    await userEvent.click(screen.getByRole("button", { name: "Remove from 2027" }))
    const sheet = await screen.findByRole("dialog", { name: "Remove YUSUF OMAR KHAMIS from 2027?" })
    expect(within(sheet).getByText("Their seat goes to the next child waiting.")).toBeTruthy()
    await userEvent.click(within(sheet).getByRole("button", { name: "Remove from 2027" }))
    await waitFor(() => expect(within(sheet).getByRole("alert").textContent).toBe("A student with a payment stays."))
    expect(actions.removeStudent).toHaveBeenCalledWith("c1")
  })

  test("a seat's popover opens the page with the sheet open; Move sends the class picked", async () => {
    actions.moveStudent.mockResolvedValue({ status: "done" })
    render(<CurrentStudentActions leadId="c1" name="YUSUF OMAR KHAMIS" className="FORM 2" year={2027} opening="move" sees={BOTH} />)
    const sheet = await screen.findByRole("dialog", { name: "Move to another class" })
    await userEvent.click(within(sheet).getByRole("button", { name: "FORM 1" }))
    await waitFor(() => expect(actions.moveStudent).toHaveBeenCalledWith("c1", "FORM 1"))
  })

  // School split (ADR 0011): a move into the other school needs both schools.
  test("Move offers only the classes in the schools the viewer sees", async () => {
    render(<CurrentStudentActions leadId="c1" name="YUSUF OMAR KHAMIS" className="FORM 2" year={2027} opening="move" sees={["secondary"]} />)
    const sheet = await screen.findByRole("dialog", { name: "Move to another class" })
    expect(within(sheet).getByRole("button", { name: "FORM 1" })).toBeTruthy()
    expect(within(sheet).queryByRole("tab", { name: "Primary" })).toBeNull()
    expect(within(sheet).queryByRole("tab", { name: "Nursery" })).toBeNull()
    expect(within(sheet).queryByRole("button", { name: "STD 7" })).toBeNull()
  })
})

describe("a current student's desk on the stream page", () => {
  const desks: SeatInfo[] = [{ kind: "occupied", number: "48213", locked: false }]
  const details: DeskDetail[] = [{ admissionNumber: "ADMSN-48213", studentName: "YUSUF OMAR KHAMIS", leadId: "c1", currentStudent: true, paid: 0, schoolFee: 1_900_000 }]
  const counts = { seats: 1, empty: 0, occupied: 1, booked: 0, taken: 0, locked: 0 }

  async function openDesk(mayManage: boolean) {
    render(<StreamSeatsView year={2027} title="FORM 2 A (Boys)" short="FORM 2 A" desks={desks} details={details} counts={counts} day="2027-01-10" mayManage={mayManage} />)
    const [seat] = screen.getAllByRole("button").filter((button) => button.getAttribute("aria-label")?.includes("48213"))
    await userEvent.click(seat)
    return screen.findByRole("dialog")
  }

  test("opens the student; Remove and Move open the student's page with that sheet, for staff who may", async () => {
    const pop = await openDesk(true)
    expect(within(pop).getByRole("link", { name: "Open the student" }).getAttribute("href")).toBe("/staff/applicants/c1")
    expect(within(pop).getByRole("link", { name: "Remove from 2027" }).getAttribute("href")).toBe("/staff/applicants/c1?do=remove")
    expect(within(pop).getByRole("link", { name: "Move to another class" }).getAttribute("href")).toBe("/staff/applicants/c1?do=move")
  })

  test("staff who may not manage current students only open the student", async () => {
    const pop = await openDesk(false)
    expect(within(pop).getByRole("link", { name: "Open the student" })).toBeTruthy()
    expect(within(pop).queryByRole("link", { name: "Remove from 2027" })).toBeNull()
  })
})
