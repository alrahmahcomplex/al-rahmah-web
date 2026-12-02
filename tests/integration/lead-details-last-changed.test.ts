import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead, updateGuardianContact } from "@/lib/services/leads"
import { getLeadDetailsLastChanged } from "@/lib/services/system-audit"

import { asSystem, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// When the details a Re-application compares last changed (prototype
// XscvDpZzbCKhQWiPZ8W8oD v2): the lead's compared fields and those of the
// contact it holds now, and nothing else.

const DAY = 24 * 60 * 60 * 1000

async function newLead() {
  const thisYear = Number(tanzaniaToday().slice(0, 4))
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "Changed Parent", relationship: "Mother", phone: `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}` } },
    student: { fullName: `Changed Pupil ${randomUUID().slice(0, 8)}`, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: tanzaniaToday() },
  })
  if (!created.ok) throw new Error(JSON.stringify(created.error))
  return asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string; contact: string; created: Date }>(
      "select id, guardian_contact_id as contact, created_at as created from public.leads where id = $1",
      [created.data.leadId],
    )
    return rows[0]
  })
}

// An audit row written at a set time, as the trigger writes one.
async function auditRow(table: "leads" | "guardian_contacts", rowId: string, leadId: string | null, values: Record<string, unknown>, at: Date) {
  await asSystem((sql) =>
    sql.query(
      `insert into public.audit_log (table_name, row_id, lead_id, action, old_values, new_values, scope, actor_kind, created_at)
       values ($1, $2, $3, 'update', '{}'::jsonb, $4::jsonb, 'lead', 'system', $5)`,
      [table, rowId, leadId, JSON.stringify(values), at.toISOString()],
    ),
  )
}

const lastChanged = async (leadId: string) => {
  const read = await getLeadDetailsLastChanged(await signedIn(ADMISSIONS), leadId)
  if (!read.ok) throw new Error(read.error)
  return Date.parse(read.data)
}

describe("when a lead's compared details last changed", () => {
  test("a new lead answers about when it was made", async () => {
    const lead = await newLead()
    const changed = await lastChanged(lead.id)
    expect(changed).toBeGreaterThanOrEqual(lead.created.getTime())
    expect(changed - lead.created.getTime()).toBeLessThan(60_000)
  })

  test("a change to the contact it holds counts, as soon as it is saved", async () => {
    const lead = await newLead()
    const before = Date.now()
    expect((await updateGuardianContact(await signedIn(ADMISSIONS), lead.contact, { fullName: "Changed Parent Renamed" })).ok).toBe(true)
    expect(await lastChanged(lead.id)).toBeGreaterThanOrEqual(before - 1000)
    expect(await lastChanged(lead.id)).toBeGreaterThan(lead.created.getTime())
  })

  test("only the compared fields count, on the lead and on the contact it holds now", async () => {
    const lead = await newLead()
    const made = lead.created.getTime()
    const at = (days: number) => new Date(made + days * DAY)

    await auditRow("leads", lead.id, lead.id, { father_full_name: "OMARI JUMANNE SALIM" }, at(1))
    expect(await lastChanged(lead.id)).toBe(at(1).getTime())

    await auditRow("guardian_contacts", lead.contact, null, { phone: "+255713402668" }, at(2))
    expect(await lastChanged(lead.id)).toBe(at(2).getTime())

    // Not the details: a status, a visit day; another family's contact.
    await auditRow("leads", lead.id, lead.id, { status: "Interviewed" }, at(3))
    await auditRow("leads", lead.id, lead.id, { visit_date: tanzaniaToday() }, at(4))
    await auditRow("guardian_contacts", randomUUID(), null, { phone: "+255700000001" }, at(5))
    expect(await lastChanged(lead.id)).toBe(at(2).getTime())

    // Moving to another contact is a change; that contact's own changes count from then on.
    await auditRow("leads", lead.id, lead.id, { guardian_contact_id: lead.contact }, at(6))
    expect(await lastChanged(lead.id)).toBe(at(6).getTime())

    // The custodian's relationship lives on the lead, not on the contact.
    await auditRow("leads", lead.id, lead.id, { custodian_relationship: "Father" }, at(7))
    expect(await lastChanged(lead.id)).toBe(at(7).getTime())
    await auditRow("guardian_contacts", lead.contact, null, { relationship: "Mother" }, at(8))
    expect(await lastChanged(lead.id)).toBe(at(7).getTime())
  })

  test("every seeded role reads it; a missing lead is refused", async () => {
    const lead = await newLead()
    for (const person of [MANAGER, ADMISSIONS, ACCOUNTANT]) {
      expect((await getLeadDetailsLastChanged(await signedIn(person), lead.id)).ok, person.roleName).toBe(true)
    }
    const missing = await (await signedIn(ADMISSIONS)).rpc("lead_details_last_changed", { lead_id: randomUUID() })
    expect(missing.error?.message).toBe("not_found")
  })
})
