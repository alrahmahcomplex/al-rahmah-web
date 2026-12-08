import { render, screen, within } from "@testing-library/react"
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
import { CurrentStudentActions } from "@/app/staff/applicants/[id]/current-student-sheets"

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset()
})

describe("Move to another class and Remove from 2027", () => {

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
