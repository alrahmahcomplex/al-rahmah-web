import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({
  applyFatherAction: vi.fn(),
  sendSiblingRequest: vi.fn(),
}))
vi.mock("@/app/staff/re-applications/[id]/apply-father-actions", () => ({
  applyFatherAction: actions.applyFatherAction,
}))
vi.mock("@/app/staff/applicants/[id]/sibling-actions", () => ({
  saveFatherName: vi.fn(),
  savePreviousSchool: vi.fn(),
  sendSiblingRequest: actions.sendSiblingRequest,
  previewGrant: vi.fn(),
  decideSibling: vi.fn(),
}))
const toasts = vi.hoisted(() => vi.fn())
vi.mock("@/components/kit", async (original) => ({
  ...(await original<typeof import("@/components/kit")>()),
  toast: toasts,
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { ApplyFatherName } from "@/app/staff/re-applications/[id]/apply-father"

// Apply on a Re-application's Father's full name row (#421; prototype
// R7iqdhBfR5fPRu12jTbxMz, case 3): a name that would take the child out of
// the sibling count asks first, and nothing is saved until staff confirm.

const YUSUF = {
  leadId: "yusuf",
  firstName: "YUSUF",
  studentName: "YUSUF ALI HASSAN MOHAMED",
  father: "ALI HASSAN MOHAMED",
}
const ASK = {
  status: "ask-different",
  father: "OMARI JUMA SALIM",
  sibling: YUSUF,
  moves: ["AMINA: TZS 1,080,000 becomes TZS 1,200,000."],
  discounted: true,
}

function renderApply(pronoun: string | null = "She") {
  render(
    <ApplyFatherName
      reApplicationId="re-app"
      leadId="amina"
      studentName="AMINA ALI HASSAN MOHAMED"
      sent="OMARI JUMA SALIM"
      enrolled={false}
      pronoun={pronoun}
      offered
    />,
  )
}

async function apply() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply Father’s full name" }))
  })
  return screen.findByRole("dialog", {
    name: "The fathers’ names don’t match",
  })
}

describe("Apply on a father's name that is clearly different from the siblings'", () => {
  beforeEach(() => {
    actions.applyFatherAction.mockReset()
    toasts.mockReset()
  })

  it("asks first: both names, what it does to the 10% and the fees, nothing saved", async () => {
    actions.applyFatherAction.mockResolvedValueOnce(ASK)
    renderApply()
    const sheet = await apply()

    expect(actions.applyFatherAction).toHaveBeenCalledWith("re-app", null, null, false)
    expect(within(sheet).getByText("AMINA’s father, as sent")).toBeTruthy()
    expect(within(sheet).getByText("ALI HASSAN MOHAMED")).toBeTruthy()
    expect(
      within(sheet).getByText(
        "Applying this name takes AMINA off the Sibling 10%. She pays the full fee until the Admissions Manager grants a Sibling request. Changing it back later also needs the Manager.",
      ),
    ).toBeTruthy()
    expect(within(sheet).getByText("AMINA: TZS 1,080,000 becomes TZS 1,200,000.")).toBeTruthy()
  })

  it("keeps the name on file when staff say so", async () => {
    actions.applyFatherAction.mockResolvedValueOnce(ASK)
    renderApply()
    const sheet = await apply()
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Keep the name on file" }))
    })

    expect(actions.applyFatherAction).toHaveBeenCalledTimes(1)
    expect(toasts).toHaveBeenCalledWith("Nothing saved. The father’s name is as it was.")
  })

  it("saves on Apply this name, then offers the Sibling request", async () => {
    actions.applyFatherAction.mockResolvedValueOnce(ASK).mockResolvedValueOnce({
      status: "different",
      father: "OMARI JUMA SALIM",
      sibling: YUSUF,
      sentence: "Full fee: the fathers’ names don’t match, and no Sibling request has been sent.",
      moves: ["AMINA: TZS 1,080,000 becomes TZS 1,200,000."],
    })
    renderApply()
    const sheet = await apply()
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Apply this name" }))
    })

    expect(actions.applyFatherAction).toHaveBeenLastCalledWith("re-app", null, null, true)
    expect(toasts).toHaveBeenCalledWith("Father’s full name applied. AMINA pays the full fee for now.", { tone: "good" })
    expect(
      await screen.findByRole("dialog", {
        name: "Request the Sibling discount",
      }),
    ).toBeTruthy()
  })

  it("names the child again when the Boy / Girl answer is not known", async () => {
    actions.applyFatherAction.mockResolvedValueOnce(ASK)
    renderApply(null)
    const sheet = await apply()

    expect(
      within(sheet).getByText(
        "Applying this name takes AMINA off the Sibling 10%. AMINA pays the full fee until the Admissions Manager grants a Sibling request. Changing it back later also needs the Manager.",
      ),
    ).toBeTruthy()
  })

  it("says the group when the child's own fee does not rise", async () => {
    actions.applyFatherAction.mockResolvedValueOnce({
      ...ASK,
      discounted: false,
      moves: [],
    })
    renderApply()
    const sheet = await apply()

    expect(
      within(sheet).getByText(
        "Applying this name takes AMINA out of the sibling group until the Admissions Manager grants a Sibling request. Changing it back later also needs the Manager.",
      ),
    ).toBeTruthy()
    expect(within(sheet).queryByText("Fees that change")).toBeNull()
  })
})

describe("Apply this name clicked twice", () => {
  beforeEach(() => {
    actions.applyFatherAction.mockReset()
    toasts.mockReset()
  })

  it("saves once, so the Sibling request the save opens stays open", async () => {
    let finish: (value: unknown) => void = () => {}
    actions.applyFatherAction.mockResolvedValueOnce(ASK).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    renderApply()
    const sheet = await apply()
    const button = within(sheet).getByRole("button", { name: "Apply this name" })
    fireEvent.click(button)
    fireEvent.click(button)
    await act(async () => {
      finish({
        status: "different",
        father: "OMARI JUMA SALIM",
        sibling: YUSUF,
        sentence: "Full fee: the fathers’ names don’t match, and no Sibling request has been sent.",
        moves: [],
      })
    })

    expect(actions.applyFatherAction).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole("dialog", { name: "Request the Sibling discount" })).toBeTruthy()
  })
})

describe("Apply on a father's name with no sibling question", () => {
  beforeEach(() => {
    actions.applyFatherAction.mockReset()
    toasts.mockReset()
  })

  it("saves at once and says so", async () => {
    actions.applyFatherAction.mockResolvedValueOnce({
      status: "saved",
      message: "Father’s full name applied to the application.",
    })
    renderApply()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Father’s full name" }))
    })

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(toasts).toHaveBeenCalledWith("Father’s full name applied to the application.", { tone: "good" })
  })

  it("shows why it was refused beside the button", async () => {
    actions.applyFatherAction.mockResolvedValueOnce({
      status: "refused",
      message: "This application has been closed, so it can't be changed. Reload the page.",
    })
    renderApply()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Father’s full name" }))
    })

    expect(screen.getByText("This application has been closed, so it can't be changed. Reload the page.")).toBeTruthy()
  })
})
