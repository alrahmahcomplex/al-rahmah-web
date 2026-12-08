import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { OtherSchoolCard, SIBLING_FEE_RULE, SiblingRows } from "@/components/kit"

// The school split's kit parts (#618, prototype v6): what each shows and
// which button it offers. How they look is checked on the Design page.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
  usePathname: () => "/staff/family",
}))

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

describe("OtherSchoolCard", () => {
  it("shows the name and class only, and says why", () => {
    render(<OtherSchoolCard name="IDRISA YUSUF SAIDI" studentClass="STD 3" school="primary" headingId="oth" />)
    const card = screen.getByRole("region", { name: "IDRISA YUSUF SAIDI" })
    expect(within(card).getByText("STD 3")).toBeInTheDocument()
    expect(within(card).getByText("In the primary school. Only the name and class show here.")).toBeInTheDocument()
    expect(within(card).queryByRole("link")).toBeNull()
    expect(within(card).queryByRole("button")).toBeNull()
  })
})

describe("SiblingRows", () => {
  it("one line a child, the fee Tag, the other school's child as name and class, and the rule once", () => {
    const onOpen = vi.fn()
    render(
      <SiblingRows
        rows={[
          { key: "r", name: "RAHIM YUSUF SAIDI", studentClass: "FORM 2", status: "Enrolled", fee: { text: "Full fee", tone: "line" }, href: "/staff/applicants/r" },
          { key: "h", name: "HALIMA YUSUF SAIDI", studentClass: "STD 7", status: "Interviewed", fee: { text: "Sibling 10%", tone: "ok" }, here: true },
          { key: "a", name: "AMINA YUSUF SAIDI", studentClass: "KG 2", status: "Applied", fee: { text: "Sibling 10%", tone: "ok" }, onOpen },
          { key: "i", name: "IDRISA YUSUF SAIDI", studentClass: "STD 3", otherSchool: "secondary" },
        ]}
      />,
    )
    const rows = screen.getAllByRole("listitem")
    expect(rows).toHaveLength(4)

    expect(within(rows[0]).getByRole("link", { name: "RAHIM YUSUF SAIDI" })).toHaveAttribute("href", "/staff/applicants/r")
    expect(rows[0]).toHaveTextContent("FORM 2")
    expect(rows[0]).toHaveTextContent("Enrolled")
    expect(rows[0]).toHaveTextContent("Full fee")

    // The child whose record this is: no link to itself.
    expect(rows[1]).toHaveAttribute("aria-current", "true")
    expect(within(rows[1]).queryByRole("link")).toBeNull()
    expect(within(rows[1]).queryByRole("button")).toBeNull()

    fireEvent.click(within(rows[2]).getByRole("button", { name: "AMINA YUSUF SAIDI" }))
    expect(onOpen).toHaveBeenCalledOnce()

    // The other school: name and class, no status, no fee, nothing to open.
    expect(rows[3]).toHaveTextContent("IDRISA YUSUF SAIDI")
    expect(rows[3]).toHaveTextContent("STD 3")
    expect(rows[3]).toHaveTextContent("In the secondary school. Only the name and class show here.")
    expect(rows[3]).not.toHaveTextContent(/fee|Sibling|Applied/)
    expect(within(rows[3]).queryByRole("link")).toBeNull()

    expect(screen.getAllByText(SIBLING_FEE_RULE)).toHaveLength(1)
    expect(SIBLING_FEE_RULE).toBe("Same father’s name: one full fee, 10% off the others.")
  })
})
