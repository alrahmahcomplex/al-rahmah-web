import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { AccessRequestCard, NoAccess, OtherSchoolCard, PageHeader, SIBLING_FEE_RULE, SiblingRows } from "@/components/kit"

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

describe("NoAccess", () => {
  it("asks: names what is hidden and who gets the request, and Request access sends it", () => {
    const onRequest = vi.fn()
    const { container } = render(<NoAccess thing="applicants" request={{ state: "ask", to: "IDRISA MOHAMED" }} onRequest={onRequest} />)
    expect(screen.getByText("You don’t have access to applicants.")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Send request to IDRISA MOHAMED to get access.")
    expect(container.querySelector('[data-illustration="locked"]')).not.toBeNull()
    const button = screen.getByRole("button", { name: "Request access" })
    expect(button).toBeEnabled()
    fireEvent.click(button)
    expect(onRequest).toHaveBeenCalledOnce()
    expect(screen.getAllByRole("button")).toHaveLength(1)
  })

  it("sent: a Request sent that can't be pressed, and who has it", () => {
    const onRequest = vi.fn()
    render(<NoAccess thing="applicants" request={{ state: "sent", to: "IDRISA MOHAMED" }} onRequest={onRequest} />)
    expect(screen.getByRole("status")).toHaveTextContent("Sent to IDRISA MOHAMED. This opens once your role has access.")
    const button = screen.getByRole("button", { name: "Request sent" })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onRequest).not.toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: /Request access|Request again/ })).toBeNull()
  })

  it("declined: who declined and when, and Request again asks again", () => {
    const onRequest = vi.fn()
    render(<NoAccess thing="this family" request={{ state: "declined", by: "IDRISA MOHAMED", on: "2 Dec" }} onRequest={onRequest} />)
    expect(screen.getByText("You don’t have access to this family.")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("IDRISA MOHAMED declined on 2 Dec.")
    fireEvent.click(screen.getByRole("button", { name: "Request again" }))
    expect(onRequest).toHaveBeenCalledOnce()
  })
})

describe("PageHeader back and School tag", () => {
  it("puts a Back link before the title", () => {
    render(<PageHeader title="The Saidi family" back={{ fallback: "/staff", within: "/staff" }} />)
    const back = screen.getByRole("link", { name: "Back" })
    expect(back).toHaveAttribute("href", "/staff")
    const heading = screen.getByRole("heading", { level: 1, name: "The Saidi family" })
    expect(back.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("names the school after the count, and shows neither when not given", () => {
    const { rerender } = render(<PageHeader title="Applicants" count={57} countLabel="57 applicants" school="secondary" />)
    expect(screen.getByText("Secondary school")).toBeInTheDocument()
    rerender(<PageHeader title="Applicants" count={57} school="primary" />)
    expect(screen.getByText("Primary school")).toBeInTheDocument()
    rerender(<PageHeader title="Applicants" count={57} />)
    expect(screen.queryByText(/school$/)).toBeNull()
    expect(screen.queryByRole("link", { name: "Back" })).toBeNull()
  })
})

describe("OtherSchoolCard", () => {
  it("shows the name and class only, and says why", () => {
    render(<OtherSchoolCard name="IDRISA YUSUF SAIDI" studentClass="STD 3" school="primary" headingId="oth" />)
    const card = screen.getByRole("region", { name: "IDRISA YUSUF SAIDI" })
    expect(within(card).getByText("STD 3")).toBeInTheDocument()
    expect(within(card).getByText("In the primary school. Only the name and class show here.")).toBeInTheDocument()
    expect(within(card).queryByRole("link")).toBeNull()
    expect(within(card).queryByRole("button")).toBeNull()
  })

  it("is still a region named by the student without a heading id", () => {
    render(<OtherSchoolCard name="IDRISA YUSUF SAIDI" studentClass="STD 3" school="secondary" />)
    expect(screen.getByRole("region", { name: "IDRISA YUSUF SAIDI" })).toHaveTextContent("In the secondary school.")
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

describe("AccessRequestCard", () => {
  it("says who asks, from where and when, with an Add for each permission and Decline", () => {
    const onAdd = vi.fn()
    const onDecline = vi.fn()
    render(
      <AccessRequestCard
        name="ZAINABU MSHAMU"
        from="Applicants"
        when="today 09:14"
        permissions={[
          { id: "school.primary", label: "Access primary school data" },
          { id: "school.secondary", label: "Access secondary school data" },
        ]}
        onAdd={onAdd}
        onDecline={onDecline}
      />,
    )
    const card = screen.getByRole("region", { name: "Access request" })
    expect(card).toHaveTextContent("ZAINABU MSHAMU asks for access")
    expect(card).toHaveTextContent("From Applicants · today 09:14")
    fireEvent.click(screen.getByRole("button", { name: "Add “Access secondary school data”" }))
    expect(onAdd).toHaveBeenCalledWith("school.secondary")
    expect(screen.getByRole("button", { name: "Add “Access primary school data”" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Decline" }))
    expect(onDecline).toHaveBeenCalledOnce()
    expect(screen.queryByText("Selected below. Press Save changes.")).toBeNull()
  })

  it("with every permission selected: no Add, the line to save, and Decline", () => {
    render(<AccessRequestCard name="ZAINABU MSHAMU" from="the Family page" when="today 09:14" permissions={[]} />)
    expect(screen.getByText("Selected below. Press Save changes.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument()
  })
})
