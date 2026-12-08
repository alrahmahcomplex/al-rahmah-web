import { describe, expect, it } from "vitest"

import { describeLeadHistory } from "@/app/staff/applicants/[id]/history/describe"
import type { LeadHistoryEntry } from "@/lib/services/audit"

const LEAD = "11111111-1111-4111-8111-111111111111"
const CONTACT = "22222222-2222-4222-8222-222222222222"
const OTHER_CONTACT = "33333333-3333-4333-8333-333333333333"
const names: Record<string, string> = { [CONTACT]: "Amina Juma", [OTHER_CONTACT]: "Amina J. Copy" }

function entry(overrides: Partial<LeadHistoryEntry>): LeadHistoryEntry {
  return {
    id: 1,
    at: "2026-09-30T07:15:00Z",
    actor: "Test Admissions",
    record: "lead",
    recordId: LEAD,
    action: "update",
    changes: [],
    ...overrides,
  }
}

const change = (field: string, from: unknown, to: unknown) => ({ field, from, to })

// A history of one entry, described.
function describeLeadHistoryEntry(one: LeadHistoryEntry, contactNames: Record<string, string>) {
  return describeLeadHistory([one], contactNames)[0]
}

// A contact's creation, with an unconfirmed match to `match` if given.
function contactCreated(id: number, contactId: string, match: string | null = null) {
  return entry({
    id,
    record: "contact",
    recordId: contactId,
    action: "insert",
    changes: [change("full_name", null, names[contactId]), change("pending_family_match_id", null, match)],
  })
}

describe("describeLeadHistory", () => {
  it("reads a follow-up date change from its own earlier date, even when the earlier plan isn't in the history", () => {
    const described = describeLeadHistoryEntry(
      entry({
        record: "follow_ups",
        recordId: "44444444-4444-4444-8444-444444444444",
        action: "insert",
        changes: [
          change("lead_id", null, LEAD),
          change("due_on", null, "2026-10-10"),
          change("replaces_id", null, "55555555-5555-4555-8555-555555555555"),
          change("replaced_due_on", null, "2026-10-05"),
          change("change_reason", null, "The parent is travelling."),
        ],
      }),
      names,
    )

    expect(described.summary).toBe("changed the follow-up date")
    expect(described.changes).toEqual([
      { label: "Follow-up date", from: "5 Oct 2026", to: "10 Oct 2026" },
      { label: "Reason for the change", from: null, to: "The parent is travelling." },
    ])
  })

  it("says when a new lead joined a Family at the front desk", () => {
    const [described] = describeLeadHistory(
      [
        entry({ id: 5, action: "insert", changes: [change("guardian_contact_id", null, CONTACT), change("returning_family_joined", null, true)] }),
        contactCreated(1, CONTACT),
      ],
      names,
    )
    expect(described.summary).toBe("created the application and joined a Family")
    expect(described.changes).toContainEqual({ label: "Returning family: joined a Family", from: null, to: "Yes" })
  })

  it("says a lead from the Admission form was matched to a Family, not joined, while the match is unconfirmed", () => {
    const [described] = describeLeadHistory(
      [
        entry({ id: 6, action: "insert", changes: [change("guardian_contact_id", null, OTHER_CONTACT), change("returning_family_joined", null, true)] }),
        contactCreated(5, OTHER_CONTACT, CONTACT),
        contactCreated(1, CONTACT),
      ],
      names,
    )
    expect(described.summary).toBe("created the application, matched to a known Family but not yet confirmed")
  })

  it("says a later child joined when the contact's match was confirmed before it was created", () => {
    const [described] = describeLeadHistory(
      [
        entry({ id: 8, action: "insert", changes: [change("guardian_contact_id", null, OTHER_CONTACT), change("returning_family_joined", null, true)] }),
        entry({ id: 7, record: "contact", recordId: OTHER_CONTACT, changes: [change("pending_family_match_id", CONTACT, null)] }),
        contactCreated(5, OTHER_CONTACT, CONTACT),
      ],
      names,
    )
    expect(described.summary).toBe("created the application and joined a Family")
  })

  it("names a confirmed Family match: the lead moved onto the contact its own was matched to", () => {
    // Confirming may clear the old contact's match before or after moving the
    // lead; either way the move reads as a confirmation.
    for (const clearedFirst of [true, false]) {
      const leadMove = clearedFirst ? 10 : 9
      const described = describeLeadHistory(
        [
          entry({ id: clearedFirst ? 9 : 10, record: "contact", recordId: OTHER_CONTACT, changes: [change("pending_family_match_id", CONTACT, null)] }),
          entry({ id: leadMove, changes: [change("guardian_contact_id", OTHER_CONTACT, CONTACT)] }),
          contactCreated(5, OTHER_CONTACT, CONTACT),
        ].sort((a, b) => b.id - a.id),
        names,
      )
      const moved = described.find((e) => e.id === leadMove)!
      expect(moved.summary).toBe("confirmed the Family match")
      expect(moved.changes).toEqual([{ label: "Parent or guardian", from: "Amina J. Copy", to: "Amina Juma" }])
    }
  })

  it("names a rejected Family match: the Family cause cleared, the contact kept", () => {
    const described = describeLeadHistoryEntry(entry({ changes: [change("returning_family_joined", true, false)] }), names)
    expect(described.summary).toBe("rejected the Family match")
    expect(described.changes).toEqual([{ label: "Returning family: joined a Family", from: "Yes", to: "No" }])
  })

  it("names a separation: a contact of its own and the Family cause cleared", () => {
    const described = describeLeadHistoryEntry(
      entry({ changes: [change("guardian_contact_id", CONTACT, OTHER_CONTACT), change("returning_family_joined", true, false)] }),
      names,
    )
    expect(described.summary).toBe("separated the applicant from their Family")
  })

  it("names a separation of a lead that never joined: moved onto a copy, not onto a matched contact", () => {
    const [moved] = describeLeadHistory(
      [
        entry({ id: 9, at: "2026-09-30T09:00:01Z", changes: [change("guardian_contact_id", CONTACT, OTHER_CONTACT)] }),
        contactCreated(8, OTHER_CONTACT),
        contactCreated(1, CONTACT),
      ],
      names,
    )
    expect(moved.summary).toBe("separated the applicant from their Family")
  })

  it("describes an unconfirmed Family match on a contact, and its clearing", () => {
    const matched = describeLeadHistoryEntry(
      entry({
        record: "contact",
        recordId: OTHER_CONTACT,
        action: "insert",
        changes: [change("full_name", null, "Amina J. Copy"), change("origin", null, "admission_form"), change("pending_family_match_id", null, CONTACT)],
      }),
      names,
    )
    expect(matched.summary).toBe("added the parent or guardian Amina J. Copy, matched to a known Family but not yet confirmed")
    expect(matched.changes).toContainEqual({ label: "Unconfirmed Family match", from: null, to: "Amina Juma" })
    expect(matched.changes).toContainEqual({ label: "Added from", from: null, to: "Admission form" })

    const cleared = describeLeadHistoryEntry(
      entry({ record: "contact", recordId: OTHER_CONTACT, changes: [change("pending_family_match_id", CONTACT, null)] }),
      names,
    )
    expect(cleared.summary).toBe("closed the unconfirmed Family match of Amina J. Copy")
    expect(cleared.changes).toEqual([{ label: "Unconfirmed Family match", from: "Amina Juma", to: "None" }])
  })
})
