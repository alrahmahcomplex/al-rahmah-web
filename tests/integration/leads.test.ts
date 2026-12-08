import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead, getLead, type CreateLeadInput, type NewContact, type NewStudent } from "@/lib/services/leads"

import { inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// The lead module against local Supabase, signed in as each seeded role. Each
// test invents its own names and numbers, so runs never collide with one
// another or with the seeded fixtures (+255 700 000 xxx).

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function nineDigits() {
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  return `7${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

function uniqueName(prefix = "Pupil") {
  return `${prefix} ${randomUUID().slice(0, 8)}`
}

function contact(overrides: Partial<NewContact> = {}): NewContact {
  return { fullName: "Test Parent", relationship: "Mother", phone: `0${nineDigits()}`, ...overrides }
}

function student(overrides: Partial<NewStudent> = {}): NewStudent {
  return { fullName: uniqueName(), className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day", ...overrides }
}

function walkIn(input: { contact?: NewContact; student?: NewStudent; visitDate?: string } = {}): CreateLeadInput {
  return {
    guardian: { contact: input.contact ?? contact() },
    student: input.student ?? student(),
    start: { kind: "walk-in", visitDate: input.visitDate ?? today },
  }
}

async function rows<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

describe("duplicates", () => {
  test("two people registering the same child at the same moment end with one lead", async () => {
    const [one, two] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])
    const digits = nineDigits()
    const pupil = student()
    const attempt = (client: typeof one, phone: string) =>
      createLead(client, walkIn({ contact: contact({ phone }), student: pupil }))

    const results = await Promise.all([attempt(one, `0${digits}`), attempt(two, `+255${digits}`)])

    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const refused = results.filter((r) => !r.ok)
    expect(refused).toHaveLength(1)
    expect(refused[0].ok === false && refused[0].error.kind).toBe("duplicate")
    expect(await rows("select 1 from public.leads where student_name = $1", [pupil.fullName])).toHaveLength(1)
  })
})

describe("who may create", () => {
  test("an Accountant is refused, and nothing is written", async () => {
    const pupil = student()
    const result = await createLead(await signedIn(ACCOUNTANT), walkIn({ student: pupil }))
    expect(result).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await rows("select 1 from public.leads where student_name = $1", [pupil.fullName])).toHaveLength(0)
  })

  test("the secret key cannot start a walk-in", async () => {
    expect(await createLead(secretClient(), walkIn())).toEqual({ ok: false, error: { kind: "forbidden" } })
  })
})

describe("the Admission form start", () => {
  test("the form can share only a contact an earlier child of the form created", async () => {
    const staff = await signedIn(ADMISSIONS)
    const deskLead = await createLead(staff, walkIn())
    if (!deskLead.ok) throw new Error("setup failed")
    const desk = await getLead(staff, deskLead.data.leadId)
    if (!desk.ok) throw new Error("setup failed")

    const forDesk = await createLead(secretClient(), {
      guardian: { contactId: desk.data.contact!.id },
      student: student(),
      start: { kind: "admission-form" },
    })
    expect(forDesk).toEqual({ ok: false, error: { kind: "invalid", field: "contact" } })

    const first = await createLead(secretClient(), {
      guardian: { contact: contact() },
      student: student(),
      start: { kind: "admission-form" },
    })
    if (!first.ok) throw new Error("setup failed")
    const [{ guardian_contact_id }] = await rows<{ guardian_contact_id: string }>(
      "select guardian_contact_id from public.leads where id = $1",
      [first.data.leadId],
    )
    const second = await createLead(secretClient(), {
      guardian: { contactId: guardian_contact_id },
      student: student(),
      start: { kind: "admission-form" },
    })
    expect(second.ok).toBe(true)
  })
})

describe("reading, writing around the module, and deleting", () => {
  test("the Admission Number cannot be changed, and a Visit date cannot be set in the future", async () => {
    await expect(
      inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        await sql.query("update public.leads set admission_number = 'ADMSN-00000' where admission_number = 'ADMSN-90001'")
      }),
    ).rejects.toThrow(/admission_number_locked/)

    await expect(
      inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        await sql.query(
          "update public.leads set visit_date = public.tanzania_today() + 1 where admission_number = 'ADMSN-90002'",
        )
      }),
    ).rejects.toThrow(/visit_date_in_future/)

    // A lead past Applied must have a Visit date.
    await expect(
      inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        await sql.query("update public.leads set visit_date = null where admission_number = 'ADMSN-90002'")
      }),
    ).rejects.toThrow(/leads_check/)
  })
})
