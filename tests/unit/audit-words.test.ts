
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { EMPTY_AUDIT_LOOKUPS, describeAuditEntry, type AuditLookups } from "@/app/staff/_audit-words"
import { SUPER_ADMIN_ROLE_ID } from "@/lib/services/staff-admin"
import type { AuditEntry } from "@/lib/services/system-audit"

const LEAD_ID = "7c1e4b2a-93d0-4f1e-a8c5-2b6d1e0f9a41"
const CONTACT_ID = "d40a77c3-1b52-4e8a-9f60-55c2a1b3e7d0"
const AGENT_ID = "e5c3a1f7-9b2d-4e06-8a14-7f0b2d6c9e31"
const STAFF_ID = "8c4f2a6e-0b3d-4e19-95a7-1d6c3e0b8f22"
const ROLE_A = "b9e1c370-4a2f-4d8b-a6c5-2e0f7d1b3a94"
const ROLE_B = "06d3f8a2-7c1e-4b59-9e40-5a2c8d1f6b73"
const STREAM_A = "5d1f3b7a-9c2e-4e80-a6b4-1f0d8c3e7a25"
const STREAM_B = "a0e6c2d8-4b1f-4937-9e5a-7c3b1d0f8e62"
const BATCH_ID = "3a6c1e08-5d2b-4f97-a0e3-8b1c7d4f2e60"

const LOOKUPS: AuditLookups = {
  ...EMPTY_AUDIT_LOOKUPS,
  leads: {
    [LEAD_ID]: { name: "Amina Juma", admissionNumber: "ADMSN-40719" },
  },
  contacts: {
    [CONTACT_ID]: "Mariamu Juma",
  },
  contactLeads: {
    [CONTACT_ID]: { id: LEAD_ID, name: "Amina Juma", admissionNumber: "ADMSN-40719" },
  },
  streams: {
    [STREAM_A]: { name: "STD 1 A", year: 2027, openedAt: "2026-11-20T05:00:00Z" },
    [STREAM_B]: { name: "STD 1 B", year: 2027, openedAt: "2026-11-22T05:05:00Z" },
  },
  agents: {
    [AGENT_ID]: { name: "Halima Said", code: "HS-118", retired: false },
  },
  inviteBatches: {
    [BATCH_ID]: { startedAt: "2026-11-22T06:12:00Z" },
  },
  staff: {
    [STAFF_ID]: { name: "Neema Kisanga", roleId: ROLE_B },
  },
  roles: {
    [SUPER_ADMIN_ROLE_ID]: "Super Admin",
    [ROLE_A]: "Front desk",
    [ROLE_B]: "Accountant",
  },
  permissions: {
    "payments.record": "Record payments",
    "reports.view": "See reports",
  },
}

function entry(overrides: Partial<AuditEntry>): AuditEntry {
  return {
    id: 1,
    at: "2026-11-22T07:02:00Z",
    area: "lead",
    table: "leads",
    recordId: LEAD_ID,
    leadId: LEAD_ID,
    admissionNumber: "ADMSN-40719",
    action: "update",
    oldValues: null,
    newValues: null,
    actor: "Zawadi Mrema",
    ...overrides,
  }
}

describe("describeAuditEntry", () => {

  it("describes a school-fee payment insert with formatted money and date, leaving out bookkeeping columns", () => {
    const described = describeAuditEntry(
      entry({
        area: "payment",
        table: "school_fee_payments",
        recordId: "51f9c0e2-6a3d-4b7f-8e21-0c94d6a2b183",
        action: "insert",
        newValues: {
          id: "51f9c0e2-6a3d-4b7f-8e21-0c94d6a2b183",
          lead_id: LEAD_ID,
          payment_type: "first_instalment",
          amount: 450000,
          paid_on: "2026-11-20",
          recorded_by: STAFF_ID,
          recorded_at: "2026-11-22T06:51:12Z",
          request_id: "f2c8a4e6-0d1b-4e3f-9a7c-5b6e2d1f0a98",
        },
      }),
      LOOKUPS,
    )

    expect(described.event).toBe("Recorded a school-fee payment")
    expect(described.changes).toEqual([
      { label: "Payment type", from: null, to: "First instalment" },
      { label: "Amount", from: null, to: "TZS 450,000" },
      { label: "Payment date", from: null, to: "20 Nov 2026" },
    ])
    expect(described.unknownCount).toBe(0)
  })

  it("describes a refund insert with formatted money and date, leaving out bookkeeping columns (#590)", () => {
    const described = describeAuditEntry(
      entry({
        area: "payment",
        table: "school_fee_refunds",
        recordId: "6a0d1e2f-3b4c-4d5e-8f60-718293a4b5c6",
        action: "insert",
        newValues: {
          id: "6a0d1e2f-3b4c-4d5e-8f60-718293a4b5c6",
          lead_id: LEAD_ID,
          lost_seat_id: "7b1e2f30-4c5d-4e6f-9071-8293a4b5c6d7",
          amount: 120000,
          refunded_on: "2026-12-02",
          note: "Bank transfer.",
          recorded_by: STAFF_ID,
          recorded_at: "2026-12-02T06:51:12Z",
          request_id: "8c2f3041-5d6e-4f70-8182-93a4b5c6d7e8",
        },
      }),
      LOOKUPS,
    )

    expect(described.event).toBe("Recorded a refund")
    expect(described.changes).toEqual([
      { label: "Amount", from: null, to: "TZS 120,000" },
      { label: "Refund date", from: null, to: "2 Dec 2026" },
      { label: "Note", from: null, to: "Bank transfer." },
    ])
    expect(described.unknownCount).toBe(0)
  })
})
