import { describe, expect, it } from "vitest"
import { lastContactText, rowDue } from "@/app/staff/follow-ups/queue-format"
import { navFor, STAFF_NAV } from "@/app/staff/navigation"

describe("the queue's wording", () => {

  it("labels a row by how late it is, or as needing a follow-up date", () => {
    const today = "2026-10-06"
    expect(rowDue({ kind: "follow_up", dueOn: "2026-10-03", daysOverdue: 3 }, today)).toEqual({ text: "Overdue by 3 days", overdue: true })
    expect(rowDue({ kind: "follow_up", dueOn: "2026-10-06", daysOverdue: 0 }, today)).toEqual({ text: "Due today", overdue: false })
    expect(rowDue({ kind: "follow_up", dueOn: "2026-10-08", daysOverdue: 0 }, today)).toEqual({ text: "Due in 2 days", overdue: false })
    // Approved today or earlier, a reopened lead is overdue all the same.
    expect(rowDue({ kind: "needs_date", dueOn: "2026-10-06", daysOverdue: 0 }, today)).toEqual({ text: "Needs a follow-up date", overdue: true })
    expect(rowDue({ kind: "needs_date", dueOn: "2026-10-01", daysOverdue: 5 }, today)).toEqual({ text: "Needs a follow-up date", overdue: true })
  })

  it("names the last contact's method and date in Tanzania, or says there is none", () => {
    // 21:30 UTC is already the next day in Tanzania.
    expect(lastContactText({ method: "WhatsApp", contactedAt: "2026-10-01T21:30:00Z" })).toBe("Last contact: WhatsApp on 2 Oct 2026")
    expect(lastContactText(null)).toBe("No contact recorded yet")
  })
})

describe("the Follow-ups navigation entry", () => {
  it("shows to anyone who may view leads, and to no one else", () => {
    const followUps = STAFF_NAV.find((entry) => entry.label === "Follow-ups")
    expect(followUps).toMatchObject({ href: "/staff/follow-ups", label: "Follow-ups", group: "Admissions", permission: "leads.view" })
    expect(navFor(["leads.view"])).toContain(followUps)
    expect(navFor(["payments.view", "follow_ups.record"])).not.toContain(followUps)
  })
})
