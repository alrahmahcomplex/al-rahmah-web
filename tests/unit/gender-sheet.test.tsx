import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ correct: vi.fn(), outlook: vi.fn() }))
vi.mock("@/app/staff/applicants/[id]/gender-actions", () => ({
  correctGender: actions.correct,
  genderOutlookAction: actions.outlook,
}))

import { GenderSheet } from "@/app/staff/applicants/[id]/gender-sheet"

// The Boy or girl sheet (#449, v42): a change is saved only after what it
// does to the child's seat has been read and shown.

const MOVES = {
  placed: { id: "b", className: "FORM 1", label: "B", takes: "Boys" },
  moves: true,
  wouldTake: { id: "a", className: "FORM 1", label: "A", takes: "Girls" },
}

function sheet() {
  render(<GenderSheet leadId="lead-1" studentName="Juma Ali Mrisho" className="FORM 1" gender="Boy" />)
}

async function pickGirl(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Change" }))
  await user.click(screen.getByRole("radio", { name: "Girl" }))
}

beforeEach(() => {
  vi.clearAllMocks()
  actions.correct.mockResolvedValue({ status: "saved" })
})

describe("GenderSheet", () => {

  it("saves nothing when what the change does can't be read", async () => {
    actions.outlook.mockRejectedValue(new Error("offline"))
    const user = userEvent.setup()
    sheet()
    await pickGirl(user)
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled())
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("Some details could not be read. Reload the page and try again.")).toBeInTheDocument()
    expect(actions.correct).not.toHaveBeenCalled()
  })

  it("shows the warning first when Save is pressed before the read had answered for this pick", async () => {
    actions.outlook.mockResolvedValueOnce(null).mockResolvedValue(MOVES)
    const user = userEvent.setup()
    sheet()
    await pickGirl(user)
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled())
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("This moves her out of FORM 1 B (Boys).")).toBeInTheDocument()
    expect(actions.correct).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(actions.correct).toHaveBeenCalledWith("lead-1", "Girl"))
  })
})
