import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ saveFatherName: vi.fn(), correctStudent: vi.fn() }))
vi.mock("@/app/staff/applicants/[id]/sibling-actions", () => ({
  saveFatherName: actions.saveFatherName,
  savePreviousSchool: vi.fn(),
  sendSiblingRequest: vi.fn(),
  previewGrant: vi.fn(),
  decideSibling: vi.fn(),
}))
vi.mock("@/app/staff/applicants/[id]/actions", () => ({ correctStudent: actions.correctStudent, correctContact: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { NameSheet } from "@/app/staff/family/name-sheet"
import { studentFullName, type LastNameFrom } from "@/lib/names"

// Change the name on the Family page (#512): what is sent for the student's
// name when only the student's own name changes, when the last-name choice
// changes, when the father's name changes, and when the student's name is
// refused after the father's saved.

function Sheet({ studentName, father, lastNameFrom = "father_last" }: { studentName: string; father: string; lastNameFrom?: LastNameFrom | null }) {
  const [open, setOpen] = useState(true)
  return (
    <NameSheet
      leadId="lead"
      studentName={studentName}
      father={father}
      lastNameFrom={lastNameFrom}
      enrolled={false}
      compareWith={null}
      open={open}
      onOpenChange={setOpen}
      onBusy={() => {}}
    />
  )
}

const sheet = () => screen.getByRole("dialog", { name: "Change the name" })
const type = (placeholder: string, value: string) => fireEvent.change(within(sheet()).getByPlaceholderText(placeholder), { target: { value } })
const save = () =>
  act(async () => {
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }))
  })
const sentName = (call: number) => {
  const payload = actions.correctStudent.mock.calls[call][1]
  return payload.nameParts ? studentFullName(payload.nameParts, payload.nameParts.lastNameFrom) : payload.fullName
}

// Picks an answer to "One name, or two?" and lets its pause and save run.
async function answer(index: number) {
  const radios = within(await screen.findByRole("dialog", { name: "One name, or two?" })).getAllByRole("radio")
  vi.useFakeTimers()
  await act(async () => {
    fireEvent.click(radios[index])
    await vi.advanceTimersByTimeAsync(1000)
  })
  vi.useRealTimers()
}

beforeEach(() => {
  actions.saveFatherName.mockReset()
  actions.correctStudent.mockReset().mockResolvedValue({ status: "saved" })
})
afterEach(() => vi.useRealTimers())

describe("the father's name changes", () => {
  it("saves the father's name first, then the student's name from the boxes", async () => {
    actions.saveFatherName.mockResolvedValue({ status: "saved", message: "Father’s name saved." })
    render(<Sheet studentName="NEEMA JUMA MRISHO" father="JUMA SALIM MRISHO" />)
    type("Last name", "KOMBO")
    await save()

    expect(actions.saveFatherName).toHaveBeenCalledWith("lead", "JUMA SALIM KOMBO", null, null)
    expect(sentName(0)).toBe("NEEMA JUMA KOMBO")
  })

  it("does not rewrite an imported student name when only the father's middle name changes", async () => {
    actions.saveFatherName.mockResolvedValue({ status: "saved", message: "Father’s name saved." })
    render(<Sheet studentName="NEEMA MRISHO" father="JUMA SALIM MRISHO" />)
    type("Middle name", "SALEM")
    expect(sheet()).toHaveTextContent("Student’s full name: NEEMA MRISHO")
    await save()

    expect(actions.saveFatherName).toHaveBeenCalledWith("lead", "JUMA SALEM MRISHO", null, null)
    expect(actions.correctStudent).not.toHaveBeenCalled()
  })

  it("asks for all three of the father's names", async () => {
    render(<Sheet studentName="NEEMA JUMA MRISHO" father="JUMA SALIM MRISHO" />)
    type("Middle name", "")
    await save()
    expect(within(sheet()).getByRole("alert")).toHaveTextContent("all three of the father’s names")
    expect(actions.saveFatherName).not.toHaveBeenCalled()
  })
})

describe("the student's name is refused after the father's name was saved", () => {
  it("opens the sheet again saying so, and Save then sends the student's name alone", async () => {
    actions.saveFatherName
      .mockResolvedValueOnce({
        status: "question",
        fatherFullName: "ALI MUSSA KHAMISI",
        sibling: { leadId: "khalid", firstName: "KHALID", studentName: "KHALID ALI KHAMIS", father: "ALI KHAMIS" },
        holders: ["KHALID"],
      })
      .mockResolvedValue({ status: "saved", message: "Saved as one name. Still siblings." })
    actions.correctStudent.mockResolvedValueOnce({ status: "duplicate", admissionNumber: "ADMSN-00001", href: "/staff/applicants/x" })
    render(<Sheet studentName="ZUHURA ALI KHAMIS" father="ALI MUSSA KHAMIS" />)
    type("Student’s name", "KHALIDA")
    type("Last name", "KHAMISI")
    await save()
    await answer(1)

    // The father's name took the sibling's spelling, which has two names; the student's name was refused.
    expect(sentName(0)).toBe("KHALIDA ALI KHAMIS")
    const alert = await within(await screen.findByRole("dialog", { name: "Change the name" })).findByRole("alert")
    expect(alert).toHaveTextContent("The father’s name was saved, but the student’s name was not.")
    expect(within(sheet()).getByPlaceholderText("Student’s name")).toHaveValue("KHALIDA")
    expect(within(sheet()).getByPlaceholderText("Last name")).toHaveValue("KHAMIS")

    type("Student’s name", "KHADIJA")
    await save()
    expect(actions.correctStudent).toHaveBeenCalledTimes(2)
    expect(sentName(1)).toBe("KHADIJA ALI KHAMIS")
    // The father's name is not sent again, and his missing middle name is not asked for.
    expect(actions.saveFatherName).toHaveBeenCalledTimes(2)
  })
})
