import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"
import { Client } from "pg"

import { tanzaniaToday } from "@/lib/school-calendar"
import {
  correctVisitDate,
  createLead,
  getLead,
  updateGuardianContact,
  updateLeadDetails,
  type Lead,
  type NewContact,
  type NewStudent,
} from "@/lib/services/leads"

import { createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// Correcting a lead through the lead module, against local Supabase. Each test
// makes its own leads with invented names and numbers, and leaves the seeded
// fixtures alone.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function nineDigits() {
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  return `7${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

function contact(overrides: Partial<NewContact> = {}): NewContact {
  return { fullName: "Test Parent", relationship: "Mother", phone: `0${nineDigits()}`, ...overrides }
}

function student(overrides: Partial<NewStudent> = {}): NewStudent {
  return {
    fullName: `Pupil ${randomUUID().slice(0, 8)}`,
    className: "STD 2",
    enrollmentYear: thisYear + 1,
    dayOrBoarding: "Day",
    ...overrides,
  }
}

function dayBefore(date: string, days = 1) {
  const moved = new Date(`${date}T00:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() - days)
  return moved.toISOString().slice(0, 10)
}

async function rows<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

// A walk-in lead, read back. With `contactId`, a sibling on that contact.
async function walkInLead(
  input: { contact?: NewContact; contactId?: string; student?: NewStudent; visitDate?: string } = {},
): Promise<Lead> {
  const staff = await signedIn(ADMISSIONS)
  const created = await createLead(staff, {
    guardian: input.contactId ? { contactId: input.contactId } : { contact: input.contact ?? contact() },
    student: input.student ?? student(),
    start: { kind: "walk-in", visitDate: input.visitDate ?? today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const lead = await getLead(staff, created.data.leadId)
  if (!lead.ok) throw new Error("setup failed: lead missing")
  return lead.data
}

async function reread(id: string): Promise<Lead> {
  const lead = await getLead(await signedIn(ADMISSIONS), id)
  if (!lead.ok) throw new Error("lead missing")
  return lead.data
}

describe("correcting the student's details", () => {
  test("two corrections made at the same moment both stay", async () => {
    const lead = await walkInLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])
    const results = await Promise.all([
      updateLeadDetails(one, lead.id, { className: "KG 1" }),
      updateLeadDetails(other, lead.id, { dayOrBoarding: "Boarding" }),
    ])
    expect(results.every((result) => result.ok)).toBe(true)
    expect(await reread(lead.id)).toMatchObject({ className: "KG 1", dayOrBoarding: "Boarding" })
  })
})

describe("correcting the parent/guardian contact", () => {
  test("a new number that makes any sibling a duplicate of another family's lead is refused, with that lead", async () => {
    const takenPhone = `0${nineDigits()}`
    const existing = await walkInLead({ contact: contact({ phone: takenPhone }) })

    // A Family whose second child has the same name as the existing lead.
    const first = await walkInLead()
    const second = await walkInLead({ contactId: first.contact!.id, student: student({ fullName: existing.studentName }) })
    const staff = await signedIn(ADMISSIONS)

    for (const changes of [{ phone: takenPhone }, { whatsapp: takenPhone }]) {
      expect(await updateGuardianContact(staff, first.contact!.id, changes)).toEqual({
        ok: false,
        error: {
          kind: "duplicate",
          lead: { id: existing.id, admissionNumber: existing.admissionNumber, status: "Visited", closure: null },
        },
      })
    }
    expect(await reread(first.id)).toEqual(first)
    expect(await reread(second.id)).toEqual(second)
  })

  test("a change is refused when the children on the contact are not the ones the staff member saw", async () => {
    const first = await walkInLead()
    const staff = await signedIn(ADMISSIONS)
    // The form opened with one child; a brother was registered before saving.
    const second = await walkInLead({ contactId: first.contact!.id })

    expect(await updateGuardianContact(staff, first.contact!.id, { fullName: "Stale" }, [first.id])).toEqual({
      ok: false,
      error: { kind: "children-changed" },
    })
    // A child the form listed who is no longer on the contact counts too.
    expect(
      await updateGuardianContact(staff, first.contact!.id, { fullName: "Stale" }, [first.id, second.id, randomUUID()]),
    ).toEqual({ ok: false, error: { kind: "children-changed" } })
    expect((await reread(first.id)).contact!.fullName).toBe("Test Parent")

    expect((await updateGuardianContact(staff, first.contact!.id, { fullName: "Fresh" }, [second.id, first.id])).ok).toBe(true)
    expect((await reread(second.id)).contact!.fullName).toBe("Fresh")
  })

  test("a sibling registered while the contact's number changes is checked against the new number", async () => {
    const takenPhone = `0${nineDigits()}`
    const existing = await walkInLead({ contact: contact({ phone: takenPhone }) })
    const family = await walkInLead()
    const [{ user_id: userId }] = await rows<{ user_id: string }>(
      "select user_id from public.staff_members where id = $1",
      [ADMISSIONS.id],
    )

    // The correction runs in its own transaction, as Admissions Staff, and
    // stays open while the sibling is registered.
    const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await sql.connect()
    try {
      await sql.query("begin")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId, role: "authenticated" }),
      ])
      await sql.query("set local role authenticated")
      await sql.query("select public.update_guardian_contact($1, $2)", [
        family.contact!.id,
        JSON.stringify({ phone: takenPhone }),
      ])

      const sibling = createLead(await signedIn(ADMISSIONS), {
        guardian: { contactId: family.contact!.id },
        student: student({ fullName: existing.studentName }),
        start: { kind: "walk-in", visitDate: today },
      })
      await new Promise((resolve) => setTimeout(resolve, 500))
      await sql.query("commit")

      expect(await sibling).toEqual({
        ok: false,
        error: {
          kind: "duplicate",
          lead: { id: existing.id, admissionNumber: existing.admissionNumber, status: "Visited", closure: null },
        },
      })
    } finally {
      await sql.query("rollback").catch(() => {})
      await sql.end()
    }
  })
})

describe("what no correction can change", () => {
  test("the Admission Number and the status stay, even when a call asks for them", async () => {
    const lead = await walkInLead()
    const staff = await signedIn(ADMISSIONS)

    const details = await staff.rpc("update_lead_details", {
      lead_id: lead.id,
      changes: { admission_number: "ADMSN-00000", status: "Enrolled", closure: "Archived", visit_date: "2020-01-01" },
    })
    expect(details.error).toBeNull()
    const contactCall = await staff.rpc("update_guardian_contact", {
      contact_id: lead.contact!.id,
      changes: { id: randomUUID(), origin: "admission_form", pending_family_match_id: randomUUID() },
    })
    expect(contactCall.error).toBeNull()

    expect(await reread(lead.id)).toEqual(lead)
    const [stored] = await rows<{ origin: string; pending_family_match_id: string | null }>(
      "select origin::text, pending_family_match_id from public.guardian_contacts where id = $1",
      [lead.contact!.id],
    )
    expect(stored).toEqual({ origin: "front_desk", pending_family_match_id: null })
  })
})

describe("who may correct", () => {
  test("leads.edit corrects details and contacts but not the Visit date, and visits.record the other way round", async () => {
    const lead = await walkInLead({ visitDate: dayBefore(today) })
    const editor = await signedIn(await createThrowawayStaff(["leads.view", "leads.edit"]))
    const visits = await signedIn(await createThrowawayStaff(["leads.view", "visits.record"]))

    expect((await updateLeadDetails(editor, lead.id, { className: "KG 1" })).ok).toBe(true)
    expect((await updateGuardianContact(editor, lead.contact!.id, { fullName: "Edited Parent" })).ok).toBe(true)
    expect(await correctVisitDate(editor, lead.id, today)).toEqual({ ok: false, error: { kind: "forbidden" } })

    expect(await updateLeadDetails(visits, lead.id, { className: "KG 2" })).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await updateGuardianContact(visits, lead.contact!.id, { fullName: "Other" })).toEqual({
      ok: false,
      error: { kind: "forbidden" },
    })
    expect((await correctVisitDate(visits, lead.id, today)).ok).toBe(true)

    expect(await reread(lead.id)).toMatchObject({ className: "KG 1", visitDate: today, contact: { fullName: "Edited Parent" } })
  })
})
