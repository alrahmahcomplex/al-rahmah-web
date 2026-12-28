// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SaveCheck, type SaveCheckRow } from "@/components/kit/table-save"

afterEach(cleanup)

const rows = (needsReason?: boolean): SaveCheckRow[] => [
  { id: "a", name: "ZUHURA SALIM MRISHO", changes: [{ label: "Follow-up", from: "28 Dec 2026", to: "4 Jan 2027", needsReason }] },
  { id: "b", name: "ELIA JUMA NYONI", changes: [{ label: "Assignee", from: "ASHA M.", to: "JUMA K." }] },
]

const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save 2 changes" })
const box = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: "Reason" })
const type = (value: string) => fireEvent.change(box()!, { target: { value } })

describe("the Save check's Reason box", () => {
  it("is not there when no change needs a reason, and the save gets none", () => {
    const onSave = vi.fn()
    render(<SaveCheck open rows={rows()} onSave={onSave} onBack={() => {}} />)
    expect(box()).toBeNull()
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledExactlyOnceWith(null)
  })

  it("keeps Save off until a reason is written, then gives it to the save", () => {
    const onSave = vi.fn()
    render(<SaveCheck open rows={rows(true)} onSave={onSave} onBack={() => {}} />)
    expect(saveButton().disabled).toBe(true)
    type("   ")
    expect(saveButton().disabled).toBe(true)
    type("  The family is travelling. ")
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledExactlyOnceWith("The family is travelling.")
    type("")
    expect(saveButton().disabled).toBe(true)
  })

  it("waits for as many characters as the page asks for", () => {
    render(<SaveCheck open rows={rows(true)} reasonMin={3} onSave={() => {}} onBack={() => {}} />)
    type(" ab ")
    expect(saveButton().disabled).toBe(true)
    type("abc")
    expect(saveButton().disabled).toBe(false)
  })

  it("is empty when the check opens again", () => {
    const check = (open: boolean) => <SaveCheck open={open} rows={rows(true)} onSave={() => {}} onBack={() => {}} />
    const { rerender } = render(check(true))
    type("The family is travelling.")
    rerender(check(false))
    rerender(check(true))
    expect(box()!.value).toBe("")
  })
})
