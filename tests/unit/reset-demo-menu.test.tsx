import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

// The staff menu's Reset demo (prototype PpFUDfvznis7PQTW68iaGS): the row
// only for those the layout allows, the question, and what each answer does.

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
vi.mock("@/app/staff/actions", () => ({ signOut: vi.fn() }))
vi.mock("@/app/staff/_new-shell/bell-actions", () => ({ loadBellRequests: vi.fn() }))
vi.mock("@/app/staff/_new-shell/top-bar-search", () => ({ TopBarSearch: () => null }))
vi.mock("@/app/staff/demo-reset-actions", () => ({ resetDemoNow: vi.fn() }))
vi.mock("@/components/kit/toast", async (original) => ({ ...(await original<object>()), toast: vi.fn() }))

import { PersonMenu } from "@/app/staff/_new-shell/top-bar-parts"
import { resetDemoNow } from "@/app/staff/demo-reset-actions"
import { toast } from "@/components/kit/toast"

const MANAGER = { name: "Mwanahawa Kibwana", roleName: "Admissions Manager" }

async function openMenu(person: { name: string; roleName: string; canResetDemo?: boolean }) {
  const user = userEvent.setup()
  render(<PersonMenu person={person} />)
  await user.click(screen.getByRole("button", { name: /Mwanahawa Kibwana/ }))
  return user
}

beforeEach(() => vi.clearAllMocks())

describe("the person menu", () => {
  it("has no Reset demo unless the layout allows it (production, or a role without lifecycle.intervene)", async () => {
    await openMenu(MANAGER)
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Reset demo/ })).not.toBeInTheDocument()
  })

  it("asks before it resets, and Cancel changes nothing", async () => {
    const user = await openMenu({ ...MANAGER, canResetDemo: true })
    await user.click(screen.getByRole("button", { name: /^Reset demos*Back to the starting point$/ }))

    expect(screen.getByRole("dialog", { name: "Reset the demo?" })).toBeInTheDocument()
    expect(screen.getByText("Everything done since the starting point goes, for everyone. Everyone stays signed in.")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reset the demo?" })).not.toBeInTheDocument())
    expect(resetDemoNow).not.toHaveBeenCalled()
  })

  it("resets, opens Home and says so", async () => {
    vi.mocked(resetDemoNow).mockResolvedValue({ ok: true })
    const user = await openMenu({ ...MANAGER, canResetDemo: true })
    await user.click(screen.getByRole("button", { name: /^Reset demos*Back to the starting point$/ }))
    await user.click(screen.getByRole("button", { name: "Reset demo" }))

    await waitFor(() => expect(push).toHaveBeenCalledWith("/staff"))
    expect(toast).toHaveBeenCalledWith("Demo reset to the starting point.", { tone: "good" })
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reset the demo?" })).not.toBeInTheDocument())
  })

  it("keeps the question open and says so when the reset fails", async () => {
    vi.mocked(resetDemoNow).mockResolvedValue({ ok: false })
    const user = await openMenu({ ...MANAGER, canResetDemo: true })
    await user.click(screen.getByRole("button", { name: /^Reset demos*Back to the starting point$/ }))
    await user.click(screen.getByRole("button", { name: "Reset demo" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reset the demo. Try again.")
    expect(screen.getByRole("dialog", { name: "Reset the demo?" })).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })

  it("can't be closed while it runs", async () => {
    let finish: (value: { ok: boolean }) => void = () => {}
    vi.mocked(resetDemoNow).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const user = await openMenu({ ...MANAGER, canResetDemo: true })
    await user.click(screen.getByRole("button", { name: /^Reset demos*Back to the starting point$/ }))
    await user.click(screen.getByRole("button", { name: "Reset demo" }))

    const going = await screen.findByRole("button", { name: "Resetting…" })
    expect(going).toHaveAttribute("aria-busy", "true")
    await user.click(screen.getByRole("button", { name: "Cancel" }))
    await user.keyboard("{Escape}")
    expect(screen.getByRole("dialog", { name: "Reset the demo?" })).toBeInTheDocument()
    finish({ ok: true })
    await waitFor(() => expect(push).toHaveBeenCalledWith("/staff"))
  })
})
