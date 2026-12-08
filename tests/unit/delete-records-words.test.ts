import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { describeAuditEntry } from "@/app/staff/_audit-words"
import {
  mayDelete,
} from "@/app/staff/_delete-records/words"
import type { Permission } from "@/lib/permissions"
import type { AuditEntry } from "@/lib/services/system-audit"
import { getAuditLookups } from "@/lib/services/system-audit-lookups"

describe("mayDelete", () => {
  it("needs Delete records and the reach to the kind", () => {
    const with_ = (...p: string[]) => p as Permission[]
    expect(mayDelete(with_("records.delete", "leads.view"), "student")).toBe(true)
    expect(mayDelete(with_("leads.view"), "student")).toBe(false)
    expect(mayDelete(with_("records.delete"), "student")).toBe(false)
    expect(mayDelete(with_("records.delete", "agents.approve"), "marketing_agent")).toBe(true)
    expect(mayDelete(with_("records.delete", "discount_codes.manage"), "promo_code")).toBe(true)
    expect(mayDelete(with_("records.delete", "payments.record"), "fee_schedule")).toBe(true)
    expect(mayDelete(with_("records.delete", "group_links.manage"), "group_link")).toBe(true)
  })
})

describe("names of records deleted since", () => {
  it("reads a deleted sibling, agent and Promo code from their record_deleted lines", async () => {
    const SIBLING = "11111111-1111-4111-8111-111111111111"
    const AGENT = "22222222-2222-4222-8222-222222222222"
    const PROMO = "33333333-3333-4333-8333-333333333333"
    const deletedLines = [
      { row_id: SIBLING, new_values: { kind: "student", name: "ASHA KIBWANA", number: "ADMSN-90080" } },
      { row_id: AGENT, new_values: { kind: "marketing_agent", name: "SALIM ALI", number: "SAL-014" } },
      { row_id: PROMO, new_values: { kind: "promo_code", name: "Instagram", number: "INSTA27" } },
    ]
    const supabase = {
      from(table: string) {
        let action: unknown = null
        const response = () =>
          table === "audit_log" && action === "record_deleted" ? { data: deletedLines, error: null } : { data: [], error: null }
        const builder = {
          select: () => builder,
          eq: (column: string, value: unknown) => {
            if (column === "action") action = value
            return builder
          },
          in: () => builder,
          order: () => Promise.resolve(response()),
          then: (resolve: (value: ReturnType<typeof response>) => unknown) => Promise.resolve(response()).then(resolve),
        }
        return builder
      },
    } as unknown as SupabaseClient

    const entries: AuditEntry[] = [
      {
        id: 1,
        at: "2026-12-04T07:00:00Z",
        area: "lead",
        table: "sibling_group_members",
        recordId: "44444444-4444-4444-8444-444444444444",
        leadId: null,
        admissionNumber: null,
        action: "insert",
        oldValues: null,
        newValues: { sibling_of_lead_id: SIBLING },
        actor: "Zawadi Mrema",
      },
      {
        id: 2,
        at: "2026-12-04T07:00:00Z",
        area: "staff_admin",
        table: "discount_amount_changes",
        recordId: "55555555-5555-4555-8555-555555555555",
        leadId: null,
        admissionNumber: null,
        action: "insert",
        oldValues: null,
        newValues: { agent_id: AGENT, promo_code_id: PROMO },
        actor: "Zawadi Mrema",
      },
    ]
    const lookups = await getAuditLookups(supabase, entries, [])

    expect(lookups.leads[SIBLING]).toEqual({ name: "ASHA KIBWANA", admissionNumber: "ADMSN-90080", deleted: true })
    expect(lookups.agents[AGENT]).toEqual({ name: "SALIM ALI", code: "SAL-014", retired: false, deleted: true })
    expect(lookups.promoCodes[PROMO]).toEqual({ code: "INSTA27 · deleted", name: "Instagram", deleted: true })

    const described = describeAuditEntry(entries[1], lookups)
    expect(described.record).toEqual({ kind: "Agent", title: "SALIM ALI · deleted", subtitle: "SAL-014" })
    expect(described.link).toEqual({ label: "Open Agents", href: "/staff/agents" })
  })
})
