import { randomInt, randomUUID } from "node:crypto"

import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { studentFullName } from "@/lib/names"
import { tanzaniaToday } from "@/lib/school-calendar"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { searchCheckIn } from "@/lib/services/check-in-search"
import { declineLead, markLead } from "@/lib/services/lead-closure"
import { createLead, recordVisit } from "@/lib/services/leads"

import { anonClient, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Home's check-in bar as you type (prototype TP1NeoihcdmrhDAmnuuPXY v1): the
// search service against local Supabase. Each run sends its own made-up
// forms; their names carry a token no other name holds, so the counts hold
// however many leads earlier runs left.

const today = tanzaniaToday()
const year = Number(today.slice(0, 4)) + 1
const phone = () => `067${String(randomInt(0, 10_000_000)).padStart(7, "0")}`
// Letters only, so a name part never starts with a digit.
const word = (start = "C") => `${start}${Array.from({ length: 7 }, () => String.fromCharCode(97 + randomInt(0, 26))).join("")}`
const token = word("Ck")

type Form = { leadIds: string[]; numbers: string[]; names: string[] }

async function sendForm(firsts: string[], last: string): Promise<Form> {
  const dad = { fatherFirst: word(), fatherMiddle: word(), fatherLast: last }
  const children = firsts.map((first) => ({ firstName: first, ...dad }))
  const sent = await submitAdmissionForm(secretClient(), {
    submissionKey: randomUUID(),
    parent: { fullName: "", nameParts: { firstName: "Form", middleName: "Parent", lastName: word() }, relationship: "Mother", phone: phone() },
    children: children.map((parts) => ({
      fullName: studentFullName(parts),
      nameParts: parts,
      className: "KG 1" as const,
      enrollmentYear: year,
      dayOrBoarding: "Day" as const,
    })),
  })
  if (!sent.ok) throw new Error(`form failed: ${JSON.stringify(sent.error)}`)
  const numbers = sent.data.map((o) => o.admissionNumber)
  const ids = await inRolledBackTransaction(
    async (sql) => (await sql.query<{ id: string; admission_number: string }>("select id, admission_number from public.leads where admission_number = any($1::text[])", [numbers])).rows,
  )
  return { leadIds: numbers.map((n) => ids.find((r) => r.admission_number === n)!.id), numbers, names: children.map((parts) => studentFullName(parts)) }
}

// Two siblings, still waiting; one child whose visit is recorded; one closed before its visit; one registered at the desk.
let siblings: Form
let visited: Form
let closed: Form
let desk: { leadId: string; admissionNumber: string }

beforeAll(async () => {
  siblings = await sendForm([word("Amina"), word("Hamisi")], token)
  visited = await sendForm([word("Juma")], token)
  closed = await sendForm([word("Saidi")], token)
  const admissions = await signedIn(ADMISSIONS)
  const visit = await recordVisit(admissions, visited.leadIds[0], today)
  if (!visit.ok) throw new Error(`visit failed: ${JSON.stringify(visit.error)}`)
  const marked = await markLead(await signedIn(MANAGER), closed.leadIds[0], { mark: "inactive", reason: "Family requested closure" })
  if (!marked.ok) throw new Error(`mark failed: ${JSON.stringify(marked.error)}`)
  const made = await createLead(admissions, {
    guardian: { contact: { fullName: "Desk Parent", relationship: "Mother", phone: phone() } },
    student: { fullName: `${word("Neema")} ${word()} ${token}`, className: "KG 1", enrollmentYear: year, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!made.ok) throw new Error(`desk lead failed: ${JSON.stringify(made.error)}`)
  desk = made.data
})

async function search(query: string, person = ADMISSIONS) {
  const found = await searchCheckIn(await signedIn(person), query)
  if (!found.ok) throw new Error(`search failed: ${found.error}`)
  return found.data
}

describe("who is listed", () => {
  test("only Admission form children still waiting for their visit: not one visited, closed or registered at the desk", async () => {
    const found = await search(token)
    expect(found.rows.map((row) => row.leadId)).toEqual(siblings.leadIds)
    expect(found.count).toBe(2)
    expect(found.checkedIn).toBeNull()
  })

  test("brothers and sisters each have their own row, in the form's order, each counting the family's waiting children", async () => {
    const found = await search(token)
    expect(found.rows).toMatchObject([
      { leadId: siblings.leadIds[0], admissionNumber: siblings.numbers[0], studentName: siblings.names[0], className: "KG 1", sentOn: today, familyWaiting: 2 },
      { leadId: siblings.leadIds[1], admissionNumber: siblings.numbers[1], studentName: siblings.names[1], familyWaiting: 2 },
    ])
  })

  test("a family whose other children have had their visit counts only the one still waiting", async () => {
    const family = await sendForm([word("Rehema"), word("Bakari")], word("Ck"))
    const visit = await recordVisit(await signedIn(ADMISSIONS), family.leadIds[1], today)
    if (!visit.ok) throw new Error(`visit failed: ${JSON.stringify(visit.error)}`)
    const found = await search(family.names[0])
    expect(found.rows.map((row) => [row.leadId, row.familyWaiting])).toEqual([[family.leadIds[0], 1]])
  })
})

describe("matching", () => {
  test("every word starts a part of the name, in any order; inside a word is no match", async () => {
    const first = siblings.names[0].split(" ")[0]
    expect((await search(`${token.toLowerCase()} ${first.slice(0, 4)}`)).rows.map((row) => row.leadId)).toEqual([siblings.leadIds[0]])
    expect((await search(`${first} ${token}`)).rows.map((row) => row.leadId)).toEqual([siblings.leadIds[0]])
    expect((await search(token.slice(2))).rows.map((row) => row.leadId)).not.toContain(siblings.leadIds[0])
  })

  test("the Admission Number, with or without ADMSN-, with or without its leading zeros", async () => {
    const number = siblings.numbers[1]
    const digits = number.replace(/\D/g, "").replace(/^0+/, "")
    for (const typed of [number, number.toLowerCase(), number.slice(6), `ADMSN-${digits}`, digits, `admsn ${number.slice(6)}`]) {
      expect((await search(typed)).rows.map((row) => row.leadId), typed).toContain(siblings.leadIds[1])
    }
  })

  test("a full Admission Number finds that applicant alone, not the numbers it starts", async () => {
    const found = await search(siblings.numbers[0])
    expect(found.rows.map((row) => row.leadId)).toEqual([siblings.leadIds[0]])
    expect(found.count).toBe(1)
  })
})

describe("nothing waiting matches", () => {
  test("the full Admission Number of an applicant already checked in says so, with the visit date", async () => {
    expect(await search(visited.numbers[0])).toEqual({
      count: 0,
      rows: [],
      checkedIn: { leadId: visited.leadIds[0], studentName: visited.names[0], visitDate: today },
      currentStudent: null,
    })
    // A lead registered at the desk had its visit there.
    expect((await search(desk.admissionNumber)).checkedIn).toMatchObject({ leadId: desk.leadId, visitDate: today })
  })

  test("a name, or the number of a lead closed or declined before its visit, finds nothing and no checked-in applicant", async () => {
    expect(await search(visited.names[0])).toEqual({ count: 0, rows: [], checkedIn: null, currentStudent: null })
    expect(await search(closed.numbers[0])).toEqual({ count: 0, rows: [], checkedIn: null, currentStudent: null })

    const declined = await sendForm([word("Rashidi")], word("Ck"))
    const done = await declineLead(await signedIn(MANAGER), declined.leadIds[0], { reason: "Family changed plans" })
    if (!done.ok) throw new Error(`decline failed: ${JSON.stringify(done.error)}`)
    expect(await search(declined.numbers[0])).toEqual({ count: 0, rows: [], checkedIn: null, currentStudent: null })
  })
})

describe("who may search", () => {
  test("anyone who may view leads may, the Accountant too", async () => {
    expect((await search(token, ACCOUNTANT)).rows.map((row) => row.leadId)).toEqual(siblings.leadIds)
  })

  test("a role that sees no school finds nothing, the signed-out are refused, and no row reaches them", async () => {
    const noSchool = await signedIn(await createThrowawayStaff(["visits.record", "leads.edit", "payments.view"], { noSchool: true }))
    expect(await searchCheckIn(noSchool, token)).toEqual({ ok: true, data: { count: 0, rows: [], checkedIn: null, currentStudent: null } })
    expect(await searchCheckIn(anonClient(), token)).toEqual({ ok: false, error: "forbidden" })
  })
})
