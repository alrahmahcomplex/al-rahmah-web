import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import {
  confirmFamilyMatch,
  createLead,
  findFamilyByPhone,
  getLead,
  getLeadFamily,
  rejectFamilyMatch,
  separateFromFamily,
  type CreateLeadInput,
  type NewContact,
  type NewStudent,
} from "@/lib/services/leads"

import { anonClient, asSystem, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS } from "../support/fixtures"

// The Admission form start of createLead, and settling the unconfirmed Family
// match it leaves, against local Supabase. Each test invents its own names
// and numbers, so runs never collide with one another or with the seeded
// fixtures (+255 700 000 xxx).

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function nineDigits() {
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  return `7${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

function contact(overrides: Partial<NewContact> = {}): NewContact {
  return { fullName: `Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone: `0${nineDigits()}`, ...overrides }
}

function student(overrides: Partial<NewStudent> = {}): NewStudent {
  return {
    fullName: `Pupil ${randomUUID().slice(0, 8)}`,
    className: "STD 3",
    enrollmentYear: thisYear + 1,
    dayOrBoarding: "Day",
    ...overrides,
  }
}

function walkIn(guardian: CreateLeadInput["guardian"], pupil: NewStudent = student()): CreateLeadInput {
  return { guardian, student: pupil, start: { kind: "walk-in", visitDate: today } }
}

function fromForm(guardian: CreateLeadInput["guardian"], pupil: NewStudent = student()): CreateLeadInput {
  return { guardian, student: pupil, start: { kind: "admission-form" } }
}

async function created(result: Awaited<ReturnType<typeof createLead>>) {
  if (!result.ok) throw new Error(`setup failed: ${JSON.stringify(result.error)}`)
  return result.data
}

async function contactOf(leadId: string) {
  const lead = await getLead(await signedIn(ADMISSIONS), leadId)
  if (!lead.ok) throw new Error("setup failed: the lead could not be read")
  return lead.data.contact!.id
}

async function returningFamily(leadId: string) {
  const lead = await getLead(await signedIn(ADMISSIONS), leadId)
  if (!lead.ok) throw new Error("the lead could not be read")
  return lead.data.returningFamily
}

// A Family made at the front desk, with one child, and two children the
// Admission form then sent on one contact with the same parent's number: the
// second child shares the contact the first one's call created.
async function unconfirmedMatch() {
  const parent = contact()
  const staff = await signedIn(ADMISSIONS)
  const known = await created(await createLead(staff, walkIn({ contact: parent })))
  const familyContact = await contactOf(known.leadId)

  const form = secretClient()
  const first = await created(await createLead(form, fromForm({ contact: { ...parent, fullName: "Typed On The Form" } })))
  const formContact = await contactOf(first.leadId)
  const second = await created(await createLead(form, fromForm({ contactId: formContact })))

  return { parent, known, familyContact, first, second, formContact }
}

describe("the Admission form start", () => {
  test("refuses a contact the front desk created", async () => {
    const desk = await created(await createLead(await signedIn(ADMISSIONS), walkIn({ contact: contact() })))
    expect(await createLead(secretClient(), fromForm({ contactId: await contactOf(desk.leadId) }))).toEqual({
      ok: false,
      error: { kind: "invalid", field: "contact" },
    })
  })
})

describe("confirming a match", () => {
  test("moves every child on the form's contact into the Family, keeping them Returning family", async () => {
    const { parent, known, first, second, familyContact } = await unconfirmedMatch()

    const confirmed = await confirmFamilyMatch(await signedIn(ADMISSIONS), first.leadId, [first.leadId, second.leadId])
    expect(confirmed).toEqual({ ok: true, data: null })

    expect(await contactOf(first.leadId)).toBe(familyContact)
    expect(await contactOf(second.leadId)).toBe(familyContact)
    expect(await returningFamily(first.leadId)).toBe(true)
    expect(await returningFamily(second.leadId)).toBe(true)

    const family = await getLeadFamily(await signedIn(ADMISSIONS), second.leadId)
    expect(family.ok && family.data.pendingMatch).toBeNull()
    expect(family.ok && family.data.children.map((child) => [child.id, child.unconfirmed])).toEqual([
      [known.leadId, false],
      [first.leadId, false],
      [second.leadId, false],
    ])

    // Check-in now lists one parent with three children, none unconfirmed.
    const found = await findFamilyByPhone(await signedIn(ADMISSIONS), { phone: parent.phone })
    expect(found.ok && found.data.contacts.map((listed) => listed.children.map((child) => child.unconfirmed))).toEqual([
      [false, false, false],
    ])

    // And there is nothing left to confirm.
    expect(await confirmFamilyMatch(await signedIn(ADMISSIONS), first.leadId)).toEqual({
      ok: false,
      error: { kind: "no-pending-match" },
    })
  })

  test("is refused when the children on the contact are not the ones staff were shown", async () => {
    const { first, second, formContact } = await unconfirmedMatch()

    const result = await confirmFamilyMatch(await signedIn(ADMISSIONS), first.leadId, [first.leadId])
    expect(result).toEqual({ ok: false, error: { kind: "children-changed" } })
    expect(await contactOf(second.leadId)).toBe(formContact)
  })

  test("a child who would then duplicate a lead in the Family is refused, and nothing moves", async () => {
    const parent = contact()
    const pupil = student()
    const staff = await signedIn(ADMISSIONS)
    const known = await created(await createLead(staff, walkIn({ contact: parent })))
    const familyContact = await contactOf(known.leadId)
    const applied = await created(await createLead(secretClient(), fromForm({ contact: parent }, pupil)))
    // The Family's contact now also holds a number under which the same
    // child is already on file.
    const elsewhere = contact()
    const onFile = await created(await createLead(staff, walkIn({ contact: elsewhere }, pupil)))
    await asSystem((sql) =>
      sql.query("update public.guardian_contacts set whatsapp = $2 where id = $1", [
        familyContact,
        elsewhere.phone.replace(/^0/, "+255"),
      ]),
    )

    const result = await confirmFamilyMatch(staff, applied.leadId)
    expect(result.ok === false && result.error).toMatchObject({ kind: "duplicate", lead: { id: onFile.leadId } })
    expect(await contactOf(applied.leadId)).not.toBe(familyContact)
  })
})

describe("who may settle a match", () => {
  test("the Accountant and someone signed out are refused, and nothing changes", async () => {
    const { first, second, formContact } = await unconfirmedMatch()

    for (const client of [await signedIn(ACCOUNTANT), anonClient()]) {
      expect(await confirmFamilyMatch(client, first.leadId)).toEqual({ ok: false, error: { kind: "forbidden" } })
      expect(await rejectFamilyMatch(client, first.leadId)).toEqual({ ok: false, error: { kind: "forbidden" } })
      expect(await separateFromFamily(client, second.leadId)).toEqual({ ok: false, error: { kind: "forbidden" } })
    }
    expect(await contactOf(first.leadId)).toBe(formContact)
    expect(await contactOf(second.leadId)).toBe(formContact)
    expect(await returningFamily(first.leadId)).toBe(true)
  })

  test("a closed child on the contact holds the match as it is", async () => {
    const { first, second } = await unconfirmedMatch()
    await asSystem((sql) => sql.query("update public.leads set closure = 'Archived', closure_reason = 'Duplicate record' where id = $1", [second.leadId]))

    expect(await confirmFamilyMatch(await signedIn(ADMISSIONS), first.leadId)).toEqual({
      ok: false,
      error: { kind: "closed" },
    })
    expect(await rejectFamilyMatch(await signedIn(ADMISSIONS), first.leadId)).toEqual({
      ok: false,
      error: { kind: "closed" },
    })
    expect(await separateFromFamily(await signedIn(ADMISSIONS), second.leadId)).toEqual({
      ok: false,
      error: { kind: "closed" },
    })
  })
})
