import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ImgHTMLAttributes } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ setLanguage: vi.fn() }))

vi.mock("@/app/actions/language", () => ({ setLanguage: stubs.setLanguage }))
vi.mock("next/image", () => ({
  default: ({ priority, ...props }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    void priority
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt ?? ""} />
  },
}))

import { BrandTopBar } from "@/components/brand/brand-top-bar"

beforeEach(() => {
  stubs.setLanguage.mockReset().mockResolvedValue(undefined)
})

describe("BrandTopBar", () => {

  it("asks before clearing the form, and clears only on yes", async () => {
    const onClearForm = vi.fn()
    render(<BrandTopBar variant="schools" language="sw" onClearForm={onClearForm} />)
    await userEvent.click(screen.getByRole("button", { name: "Menyu" }))

    await userEvent.click(screen.getByRole("button", { name: "Futa fomu yote" }))
    expect(screen.getByText("Futa majibu yote?")).toBeInTheDocument()
    expect(onClearForm).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole("button", { name: "Hapana" }))
    expect(screen.queryByText("Futa majibu yote?")).toBeNull()
    expect(onClearForm).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole("button", { name: "Futa fomu yote" }))
    await userEvent.click(screen.getByRole("button", { name: "Ndiyo, futa" }))
    expect(onClearForm).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Menyu" })).toHaveAttribute("aria-expanded", "false")
  })
})
