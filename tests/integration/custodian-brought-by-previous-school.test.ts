import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionYears } from "@/lib/admission-form"
import { recordFollowUp, scheduleFollowUp } from "@/lib/services/follow-ups"
import { declineLead } from "@/lib/services/lead-closure"
import { approveReopeningRequest, raiseReopeningRequest } from "@/lib/services/reopening-requests"
import { createLead, updateGuardianContact, type NewContact } from "@/lib/services/leads"
import { tanzaniaToday } from "@/lib/school-calendar"

import { inRolledBackTransaction, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// The custodian relationship on each lead, who brought the student and the
// previous school (#298). The region list and the previous-school check as
// the database owner, since no API role may call them; each child's
// relationship (#312) through the leads services; corrections through update_lead_details as
// Admissions Staff; the history as the Super Admin.

const [, nextYear] = admissionYears()
const today = tanzaniaToday()

async function owner<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

function phone() {
  // A leading 06 keeps it clear of the seeded 700 000 numbers and of the
  // other test files' numbers.
  return `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

function parent(overrides: Partial<NewContact> = {}): NewContact {
  return { fullName: `Custodian Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone: phone(), ...overrides }
}

async function walkIn(
  guardian: { contact: NewContact } | { contactId: string },
  className: "STD 1" | "STD 2" = "STD 2",
): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian,
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)} Baba`, className, enrollmentYear: nextYear, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`create failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

type LeadRow = {
  guardian_contact_id: string
  custodian_relationship: string
  custodian_relationship_description: string | null
  brought_by_name: string | null
  brought_by_phone: string | null
  brought_by_relationship: string | null
  previous_school_name: string | null
  previous_school_type: string | null
  previous_school_region: string | null
  previous_school_not_known: boolean
  previous_school_country: string | null
}

async function row(leadId: string): Promise<LeadRow> {
  const [found] = await owner<LeadRow>(
    `select guardian_contact_id, custodian_relationship::text, custodian_relationship_description,
            brought_by_name, brought_by_phone, brought_by_relationship,
            previous_school_name, previous_school_type::text, previous_school_region, previous_school_not_known,
            previous_school_country
     from public.leads where id = $1`,
    [leadId],
  )
  return found
}

// Contact corrections take the Family lock, then the contact's leads, then
// the contact. Declining and approving a reopening, which recompute under the
// Family lock, now take it before their row locks, so neither can hold a lead
// a contact correction waits for while it waits for the Family lock.
describe("the lock order", () => {
  async function familyLockWaiters(sql: Client, contactId: string): Promise<number> {
    const { rows } = await sql.query<{ n: number }>(
      `select count(*)::int as n from pg_locks
       where locktype = 'advisory' and not granted and classid::int = hashtext('lead_family') and objid::int = hashtext($1)`,
      [contactId],
    )
    return rows[0].n
  }

  // Holds the lead's Family lock while `work` starts, checks that `work` waits
  // for it holding no lock on the lead's row, then lets it finish.
  async function waitsForFamilyFirst<T>(leadId: string, work: () => Promise<T>, requestId?: string): Promise<T> {
    const { guardian_contact_id: contactId } = await row(leadId)
    return inRolledBackTransaction(async (holder) => {
      await holder.query("select public.lock_families(array[$1::uuid])", [contactId])
      const running = work()
      for (let tries = 0; (await familyLockWaiters(holder, contactId)) === 0; tries++) {
        if (tries > 100) throw new Error("it never waited on the Family lock")
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      const rowFree = await inRolledBackTransaction(async (other) => {
        await other.query("select public.set_audit_actor('system')")
        const locked = await other.query("select id from public.leads where id = $1 for update skip locked", [leadId])
        if (requestId === undefined) return locked.rowCount === 1
        const request = await other.query("select id from public.reopening_requests where id = $1 for update skip locked", [
          requestId,
        ])
        return locked.rowCount === 1 && request.rowCount === 1
      })
      expect(rowFree).toBe(true)
      await holder.query("rollback")
      await holder.query("begin")
      return running
    })
  }

  test("a decline takes the Family lock before the lead's row", async () => {
    const lead = await walkIn({ contact: parent() })
    const manager = await signedIn(MANAGER)
    expect(await waitsForFamilyFirst(lead, () => declineLead(manager, lead, { reason: "Fees or cost" }))).toEqual({
      ok: true,
      data: null,
    })
  })

  test("approving a reopening takes the Family lock before the request and the lead's row", async () => {
    const lead = await walkIn({ contact: parent() })
    const manager = await signedIn(MANAGER)
    expect(await declineLead(manager, lead, { reason: "Fees or cost" })).toEqual({ ok: true, data: null })
    const raised = await raiseReopeningRequest(await signedIn(ADMISSIONS), lead, { reason: "The family is back.", source: "lead" })
    if (!raised.ok) throw new Error(`raise failed: ${JSON.stringify(raised.error)}`)
    expect(await waitsForFamilyFirst(lead, () => approveReopeningRequest(manager, raised.data), raised.data)).toEqual({
      ok: true,
      data: null,
    })
  })

  test("a decline recorded as a follow-up outcome takes the Family lock before the lead's row", async () => {
    const lead = await walkIn({ contact: parent() })
    const scheduledFollowUp = await scheduleFollowUp(await signedIn(ADMISSIONS), lead, {
      dueOn: new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10),
    })
    if (!scheduledFollowUp.ok) throw new Error(`schedule failed: ${JSON.stringify(scheduledFollowUp.error)}`)
    const manager = await signedIn(MANAGER)
    const recorded = await waitsForFamilyFirst(lead, () =>
      recordFollowUp(manager, lead, {
        followUpId: scheduledFollowUp.data.followUpId,
        comment: "The family chose a school nearer home.",
        method: "Phone call",
        contactedBy: ADMISSIONS.id,
        contactedAt: new Date(Date.now() - 60_000).toISOString(),
        outcome: { kind: "lead_declined", reason: "Enrolled elsewhere" },
      }),
    )
    expect(recorded.ok).toBe(true)
  })

  test("a contact correction takes the Family lock before the contact's leads", async () => {
    const lead = await walkIn({ contact: parent() })
    const { guardian_contact_id: contactId } = await row(lead)
    const staff = await signedIn(ADMISSIONS)
    expect(
      await waitsForFamilyFirst(lead, () =>
        updateGuardianContact(staff, contactId, { relationship: "Father" }, undefined, undefined, lead),
      ),
    ).toEqual({
      ok: true,
      data: null,
    })
    expect((await row(lead)).custodian_relationship).toBe("Father")
  })
})

