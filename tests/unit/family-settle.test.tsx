import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { FamilyPanel } from "@/app/staff/applicants/[id]/family-panel"
import type { LeadFamily, LeadFamilyChild } from "@/lib/services/leads"

// The Family card's settling steps in the Parent or guardian card (#514,
// prototype v2): the match box and Separate, with no list of children.

vi.mock("@/app/staff/applicants/[id]/family-actions", () => ({ confirmMatch: vi.fn(), rejectMatch: vi.fn(), separateLead: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

const child = (id: string, onLeadContact: boolean, unconfirmed = false): LeadFamilyChild => ({
  id,
  admissionNumber: `ADMSN-${id}`,
  studentName: `CHILD ${id}`,
  className: "STD 3",
  enrollmentYear: 2027,
  status: "Visited",
  closure: null,
  unconfirmed,
  onLeadContact,
})

const MATCH: LeadFamily["pendingMatch"] = {
  id: "c1",
  fullName: "HAMISI ALLY MRISHO",
  relationship: "Father",
  relationshipDescription: null,
  phone: "+255754318207",
  whatsapp: null,
}

describe("FamilyPanel in the Parent or guardian card", () => {
  it("shows nothing when there is no match and no one to separate from", () => {
    const { container } = render(
      <FamilyPanel leadId="a" studentName="CHILD a" family={{ pendingMatch: null, children: [child("a", true)] }} canEdit listChildren={false} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it("offers Separate without listing the children", () => {
    render(
      <FamilyPanel leadId="a" studentName="CHILD a" family={{ pendingMatch: null, children: [child("a", true), child("b", true)] }} canEdit listChildren={false} />,
    )
    expect(screen.getByRole("button", { name: "Separate from this Family" })).toBeVisible()
    expect(screen.queryByRole("table")).toBeNull()
    expect(screen.queryByText("No other children are in this Family.")).toBeNull()
  })

  it("shows the unconfirmed match with Confirm and Reject", () => {
    render(
      <FamilyPanel
        leadId="a"
        studentName="CHILD a"
        family={{ pendingMatch: MATCH, children: [child("k", false), child("a", true, true)] }}
        canEdit
        listChildren={false}
      />,
    )
    expect(screen.getByText("Unconfirmed Family match")).toBeVisible()
    expect(screen.getByRole("button", { name: "Confirm match" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Reject match" })).toBeVisible()
    expect(screen.queryByRole("table")).toBeNull()
  })

  it("shows the match to staff who may not edit, with nothing to press", () => {
    render(
      <FamilyPanel leadId="a" studentName="CHILD a" family={{ pendingMatch: MATCH, children: [child("a", true, true), child("b", true, true)] }} canEdit={false} listChildren={false} />,
    )
    expect(screen.getByText("Unconfirmed Family match")).toBeVisible()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("keeps the list on a current student's Family card", () => {
    render(<FamilyPanel leadId="a" studentName="CHILD a" family={{ pendingMatch: null, children: [child("a", true), child("b", true)] }} canEdit />)
    expect(screen.getByRole("table", { name: "Children in this Family" })).toBeVisible()
  })
})
