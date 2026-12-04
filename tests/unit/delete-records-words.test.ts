import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { EMPTY_AUDIT_LOOKUPS, describeAuditEntry } from "@/app/staff/_audit-words"
import { recordDeletedLine, recordDeletedRecord, shortLink } from "@/app/staff/_audit-words/record-deleted"
import {
  confirmMatches,
  mayDelete,
  refusalMessage,
  sheetWords,
  usedByRows,
} from "@/app/staff/_delete-records/words"
import type { Permission } from "@/lib/permissions"
import { deleteRecord, previewRecordDelete, type DeletePreview } from "@/lib/services/record-delete"
import type { AuditEntry } from "@/lib/services/system-audit"
import { getAuditLookups } from "@/lib/services/system-audit-lookups"

// The delete sheet's words (#648, prototype FEW1HMECDosyQwSExZUNBr v6), the
// one Audit line a delete leaves, and names of records deleted since.

function preview(overrides: Partial<DeletePreview>): DeletePreview {
  return {
    kind: "student",
    name: "ZAINAB JUMA HASSAN",
    confirmText: "ZAINAB JUMA HASSAN",
    identity: {},
    blocked: false,
    deleted: [],
    usedBy: [],
    kept: [],
    ...overrides,
  }
}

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

describe("confirmMatches", () => {
  it("ignores case and extra spaces, as the database does", () => {
    expect(confirmMatches("  zainab   juma hassan ", "ZAINAB JUMA HASSAN")).toBe(true)
    expect(confirmMatches("ZAINAB JUMA", "ZAINAB JUMA HASSAN")).toBe(false)
    expect(confirmMatches("insta27", "INSTA27")).toBe(true)
  })
})

describe("refusalMessage", () => {
  it("says the three approved refusals and leaves field errors to the fields", () => {
    expect(refusalMessage("student", "ZAINAB", "not_permitted")).toBe("You can no longer delete records. Nothing was deleted.")
    expect(refusalMessage("student", "ZAINAB", "no_access")).toBe("ZAINAB is now in a school you can’t see. Nothing was deleted.")
    expect(refusalMessage("student", "ZAINAB", "unavailable")).toBe("ZAINAB could not be deleted. Try again in a moment.")
    expect(refusalMessage("promo_code", "INSTA27", "unavailable")).toBe("Promo code INSTA27 could not be deleted. Try again in a moment.")
    expect(refusalMessage("student", "ZAINAB", "busy")).toBe("Someone is saving a change to this family. Nothing was deleted. Try again in a moment.")
    expect(refusalMessage("group_link", "2027", "busy")).toBe("Someone is saving a change to this record. Nothing was deleted. Try again in a moment.")
    for (const error of ["reason_required", "reason_too_long", "confirm_mismatch", "already_deleted"] as const) {
      expect(refusalMessage("student", "ZAINAB", error)).toBeNull()
    }
  })
})

describe("sheetWords", () => {
  it("lists what a student's delete takes, and what happens to a sibling and the custodian", () => {
    const words = sheetWords(
      preview({
        identity: { number: "ADMSN-40153", class: "STD 3", status: "Interviewed", entered_on: "2026-11-12T08:00:00Z", entered_by: "ZAWADI MREMA" },
        deleted: [
          { item: "student", interviews: 1, follow_ups: 2, discount_requests: 0 },
          { item: "payments", count: 2, total: 1300000, refunds: 0 },
          { item: "seat", class: "STD 3", stream_label: "B", waiting: false },
          { item: "code", code: "SAL-014", holder_kind: "agent", holder_name: "SALIM ALI" },
        ],
        kept: [
          { item: "sibling", lead_id: "x", name: "AMANI JUMA HASSAN", class: "STD 1", fee_changes: true, fee_before: 1000000, fee_after: 1200000 },
          { item: "sibling", name: "HALIMA JUMA", class: "FORM 1", school: "secondary", hidden: true },
          { item: "custodian", name: "MARIAMU JUMA", children: ["AMANI JUMA HASSAN"] },
        ],
      }),
    )
    expect(words.identity).toBe("ADMSN-40153 · STD 3 · Interviewed · Entered 12 Nov 2026 by ZAWADI MREMA")
    expect(words.gentler).toBeNull()
    expect(words.rows).toEqual([
      { label: "Student", value: "Details, history, 1 interview, 2 follow-ups" },
      { label: "Payments", value: "2 payments · TZS 1,300,000", note: { text: "Reports and totals drop by this amount", bad: true } },
      { label: "Seat", value: "STD 3 B", note: { text: "Goes to the next child waiting" } },
      { label: "Agent", value: "SAL-014 SALIM ALI", note: { text: "This student leaves the agent’s count" } },
      { label: "Sibling group", value: "AMANI JUMA HASSAN stays", note: { text: "AMANI’s fee goes from TZS 1,000,000 to TZS 1,200,000", bad: true } },
      { label: "Sibling group", value: "HALIMA JUMA · FORM 1 stays", note: { text: "HALIMA’s fee may change. Secondary school staff see it." } },
      { label: "Custodian", value: "MARIAMU JUMA", note: { text: "Kept: custodian of AMANI" } },
    ])
  })

  it("offers Remove from the year for a current student, and counts payments without amounts for staff who can't see them", () => {
    const words = sheetWords(preview({ identity: { current_student: true }, deleted: [{ item: "payments", count: 1, total: null }] }))
    expect(words.gentler).toBe("To keep the record, use Remove from the year instead.")
    expect(words.rows).toContainEqual({ label: "Payments", value: "1 payment", note: { text: "Reports and totals drop", bad: true } })
    expect(words.rows).toContainEqual({ label: "Seat", value: "None yet" })
  })

  it("offers Retire for an agent with students, and not for a retired one", () => {
    const agent = (retired: boolean) =>
      sheetWords(
        preview({
          kind: "marketing_agent",
          name: "SALIM ALI",
          identity: { code: "SAL-014", status: "Approved", retired, students: 3, registered_at: "2026-10-01T09:00:00Z" },
          deleted: [{ item: "agent", count: 2 }, { item: "sign_in", count: 1 }],
          kept: [{ item: "students", count: 1 }],
        }),
      )
    expect(agent(false).identity).toBe("SAL-014 · Approved · 3 students · Joined 1 Oct 2026")
    expect(agent(false).gentler).toBe("To keep their history, Retire them instead.")
    expect(agent(true).gentler).toBeNull()
    expect(agent(false).rows).toEqual([
      { label: "Agent", value: "2 records with SAL-014, their details and history" },
      { label: "Sign-in", value: "Deleted", note: { text: "SALIM can’t sign in to the agents site again" } },
      { label: "Students", value: "1 keeps SAL-014 and the discount they got", note: { text: "The code is never given to another agent" } },
    ])
  })

  it("offers End only for an active Promo code", () => {
    const promo = (status: string) =>
      sheetWords(preview({ kind: "promo_code", name: "Instagram", identity: { code: "INSTA27", status, amount: 25000, students: 0 } }))
    expect(promo("active").identity).toBe("INSTA27 · Active · TZS 25,000 off · no students")
    expect(promo("active").gentler).toBe("To stop new students using it, End it instead.")
    expect(promo("ended").gentler).toBeNull()
  })

  it("names what a Fee schedule and a group link take", () => {
    const fee = sheetWords(
      preview({ kind: "fee_schedule", name: "2029", identity: { bands: 4 }, deleted: [{ item: "class_seats", count: 1 }, { item: "streams", count: 0 }] }),
    )
    expect(fee.identity).toBe("2029 · 4 bands · Not used")
    expect(fee.rows).toContainEqual({ label: "Class seats", value: "Seats set for 1 class" })
    expect(fee.rows).toContainEqual({ label: "Streams", value: "None" })

    const group = sheetWords(
      preview({
        kind: "group_link",
        name: "2027",
        identity: { url: "https://chat.whatsapp.com/K3fEabcdefghLq" },
        kept: [{ item: "invitations", count: 12 }, { item: "students", count: 0 }],
      }),
    )
    expect(group.identity).toBe("2027 · chat.whatsapp.com/K3fE…Lq")
    expect(group.rows).toEqual([
      { label: "Link", value: "The 2027 link and its history" },
      { label: "Invitations sent", value: "12 stay on each student’s history" },
    ])
  })
})

describe("usedByRows", () => {
  it("drops what is unused and counts the rest in the right number", () => {
    expect(
      usedByRows([
        { item: "students", count: 1 },
        { item: "placed_or_waiting", count: 2 },
        { item: "interviews", count: 0 },
        { item: "unknown", count: 4 },
      ]),
    ).toEqual([
      { label: "Students", value: "1 student" },
      { label: "Placed or waiting for a seat", value: "2 children" },
    ])
  })
})

describe("the record delete service", () => {
  const ID = "7c1e4b2a-93d0-4f1e-a8c5-2b6d1e0f9a41"
  const client = (...answers: { data: unknown; error: unknown }[]) => {
    const rpc = vi.fn()
    for (const answer of answers) rpc.mockResolvedValueOnce(answer)
    return { client: { rpc } as unknown as SupabaseClient, rpc }
  }

  it("calls the kind's function with a dry run and reads its preview", async () => {
    const { client: supabase, rpc } = client({ data: { name: "INSTA27", confirm_text: "INSTA27", identity: {}, deleted: [{ item: "promo_code" }] }, error: null })
    const result = await previewRecordDelete(supabase, "promo_code", ID)
    expect(rpc).toHaveBeenCalledWith("delete_promo_code", { promo_code_id: ID, reason: null, confirm: null, dry_run: true })
    expect(result).toEqual({
      ok: true,
      data: { kind: "promo_code", name: "INSTA27", confirmText: "INSTA27", identity: {}, blocked: false, deleted: [{ item: "promo_code" }], usedBy: [], kept: [] },
    })
  })

  it("translates refusals, reads what uses a blocked Fee schedule, and tries a busy delete once more", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const reason = { reason: "Twice", confirm: "2029" }
    expect(await deleteRecord(client({ data: null, error: { message: "already_deleted" } }).client, "fee_schedule", ID, reason)).toEqual({
      ok: false,
      error: "already_deleted",
    })
    expect(await deleteRecord(client({ data: null, error: { code: "42501", message: "permission denied" } }).client, "fee_schedule", ID, reason)).toEqual({
      ok: false,
      error: "not_permitted",
    })
    expect(await deleteRecord(client({ data: null, error: { code: "22P02", message: "bad uuid" } }).client, "fee_schedule", ID, reason)).toEqual({
      ok: false,
      error: "not_found",
    })
    expect(
      await deleteRecord(
        client({ data: null, error: { message: "in_use", details: JSON.stringify([{ item: "students", count: 2 }]) } }).client,
        "fee_schedule",
        ID,
        reason,
      ),
    ).toEqual({ ok: false, error: "in_use", usedBy: [{ item: "students", count: 2 }] })
    expect(await deleteRecord(client({ data: null, error: { message: "boom" } }).client, "fee_schedule", ID, reason)).toEqual({
      ok: false,
      error: "unavailable",
    })

    const busy = client({ data: null, error: { message: "busy" } }, { data: { name: "2029", confirm_text: "2029" }, error: null })
    expect((await deleteRecord(busy.client, "fee_schedule", ID, reason)).ok).toBe(true)
    expect(busy.rpc).toHaveBeenCalledTimes(2)
  })
})

describe("the record_deleted Audit line", () => {
  it("says what was deleted in one line", () => {
    expect(
      recordDeletedLine({ kind: "student", name: "ZAINAB JUMA", number: "ADMSN-40153", class: "STD 3", status: "Interviewed", school_fees: { count: 2, total: 1300000 } }),
    ).toBe("ZAINAB JUMA · ADMSN-40153 · STD 3 · Interviewed · 2 payments, TZS 1,300,000")
    expect(recordDeletedLine({ kind: "marketing_agent", name: "SALIM ALI", number: "SAL-014", status: "Approved", students: 0 })).toBe(
      "SALIM ALI · SAL-014 · Approved · no students",
    )
    expect(recordDeletedLine({ kind: "promo_code", name: "Instagram", number: "INSTA27", amount: 25000, students: 1 })).toBe(
      "INSTA27 · Instagram · TZS 25,000 off · 1 student",
    )
    expect(recordDeletedLine({ kind: "fee_schedule", name: "2029" })).toBe("Fee schedule 2029")
    expect(recordDeletedLine({ kind: "group_link", name: "2027", link: "https://chat.whatsapp.com/K3fEabcdefghLq" })).toBe(
      "WhatsApp group link 2027 · chat.whatsapp.com/K3fE…Lq",
    )
    expect(shortLink("https://chat.whatsapp.com/short")).toBe("chat.whatsapp.com/short")
  })

  it("names the record as deleted", () => {
    expect(recordDeletedRecord({ kind: "student", name: "ZAINAB JUMA", number: "ADMSN-40153" })).toEqual({
      kind: "Applicant",
      title: "ZAINAB JUMA · deleted",
      subtitle: "ADMSN-40153",
    })
    expect(recordDeletedRecord({ kind: "promo_code", name: "Instagram", number: "INSTA27" }).title).toBe("INSTA27 · deleted")
  })

  it("describes the line on the Audit page with the reason and no link", () => {
    const entry: AuditEntry = {
      id: 3,
      at: "2026-12-04T07:00:00Z",
      area: "lead",
      table: null,
      recordId: null,
      leadId: null,
      admissionNumber: "ADMSN-40153",
      action: "record_deleted",
      oldValues: null,
      newValues: { kind: "student", name: "ZAINAB JUMA", number: "ADMSN-40153", class: "STD 3", reason: "Entered twice", rows_deleted: 14 },
      actor: "Zawadi Mrema",
    }
    const described = describeAuditEntry(entry, EMPTY_AUDIT_LOOKUPS)
    expect(described.event).toBe("Student record deleted")
    expect(described.record).toEqual({ kind: "Applicant", title: "ZAINAB JUMA · deleted", subtitle: "ADMSN-40153" })
    expect(described.changes).toEqual([
      { label: "Deleted", from: null, to: "ZAINAB JUMA · ADMSN-40153 · STD 3" },
      { label: "Reason", from: null, to: "Entered twice" },
    ])
    expect(described.link).toBeNull()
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
