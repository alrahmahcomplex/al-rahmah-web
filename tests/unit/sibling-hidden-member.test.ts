import { describe, expect, it } from "vitest"

import { toExplanation, type ExplanationRow } from "@/lib/services/sibling-counts"

// School split, part 3a (#617): explain_sibling_group answers a member in a
// class the caller may not see as name and class only. The app keeps it out
// of the members it explains and lists it apart.

const visible = {
  lead_id: "b5b50000-0000-4000-8000-000000000616",
  student_name: "TUMAINI KANARI HAMISI",
  class_name: "STD 3",
  status: "Interviewed",
  lead_open: true,
  legacy: false,
  basis: "request_needed",
  sibling_of_lead_id: null,
  full_payer: false,
  result: "ten",
  source: "auto",
  locked_result: null,
  reason: "lower_fee",
  notes: [],
  because_of: [],
  pending_request: null,
  decided_request: null,
  larger_discount: null,
  highest_fee: 2_100_000,
  fee_edit: null,
}

const row = {
  lead_id: visible.lead_id,
  group_id: "ca9a0000-0000-4000-8000-000000000c02",
  all_legacy: false,
  full_payer_lead_id: "ca9a0000-0000-4000-8000-000000000001",
  full_payer_tie: false,
  anchors: [],
  grants_paused: false,
  members: [
    visible,
    { lead_id: "ca9a0000-0000-4000-8000-000000000001", student_name: "QUILLA ZZCANARY HAMISI", class_name: "FORM 2", hidden: true },
  ],
} as unknown as ExplanationRow

describe("a sibling group explanation with a member in the other school", () => {
  it("explains the members the caller may see and lists the other apart, by name and class", () => {
    const explained = toExplanation(row)
    expect(explained.members.map((m) => m.leadId)).toEqual([visible.lead_id])
    expect(explained.hiddenMembers).toEqual([
      { leadId: "ca9a0000-0000-4000-8000-000000000001", studentName: "QUILLA ZZCANARY HAMISI", className: "FORM 2" },
    ])
  })

  it("takes the full payer's tie from the answer, even when the full payer is hidden", () => {
    expect(toExplanation(row).fullPayerTie).toBe(false)
    expect(toExplanation({ ...row, full_payer_tie: undefined }).fullPayerTie).toBeNull()
  })
})
