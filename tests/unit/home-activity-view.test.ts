import { describe, expect, it } from "vitest"

import { activityView, type ActivityContext } from "@/app/staff/_home/activity"
import type { Permission } from "@/lib/permissions"
import type { ActivityRow } from "@/lib/services/home-activity"

// The Admissions Manager and Admissions Staff templates' permissions that the
// log's buttons read (CONTEXT.md, Permissions).
const OFFICER: Permission[] = ["leads.view", "leads.create", "leads.edit", "visits.record", "results.send", "follow_ups.record", "payments.view"]

const TODAY = "2026-11-15"
const as = (permissions: Permission[], day = TODAY): ActivityContext => ({ today: TODAY, day, permissions })
// 08:05 in Tanzania.
const AT = "2026-11-15T05:05:00Z"
const LEAD = { leadId: "l1", admissionNumber: "ADMSN-12345", studentName: "AMANI DAUDI PETRO", className: "KG 2" as const }
const TIMED = { id: "x1", at: AT, waiting: false }

const payment = (extra: Partial<Extract<ActivityRow, { kind: "fee_paid" }>> = {}): ActivityRow => ({
  kind: "fee_paid",
  ...TIMED,
  id: "p1",
  ...LEAD,
  className: "FORM 1",
  paymentType: "initial_deposit",
  amount: 600000,
  recordedBy: "Example Accountant",
  first: true,
  open: true,
  currentStudent: false,
  beforeAnnouncing: false,
  gender: "Girl",
  seat: "FORM 1 A",
  announced: null,
  ...extra,
})

describe("a paid school fee (#433)", () => {
  it("a first payment says where the child sits, and offers the announcement with the message, never the amount", () => {
    const view = activityView(payment(), as(OFFICER))
    expect(view).toMatchObject({
      task: "School fee paid",
      details: "TZS 600,000, initial deposit. Her first payment this year. She took a seat in FORM 1 A.",
      action: { type: "announce", label: "Announce in group", paymentId: "p1", templateId: "fee_announcement_v1" },
      note: { tone: "info" },
    })
    const action = view.action as Extract<typeof view.action, { type: "announce" }>
    expect(action.message).toContain("*AMANI DAUDI PETRO* (*FORM 1*)")
    expect(action.message).not.toMatch(/600|TZS/)
    expect(action.whatsappHref).toMatch(/^https:\/\/wa\.me\/\?text=/)
    expect(activityView(payment({ gender: "Boy", seat: null }), as(OFFICER)).details).toBe("TZS 600,000, initial deposit. His first payment this year.")
  })
})
