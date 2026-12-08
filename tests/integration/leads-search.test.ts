import { randomBytes, randomInt } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import {
  createLead,
  searchLeads,
  type LeadClosure,
  type LeadListItem,
  type LeadStatus,
} from "@/lib/services/leads"

import { anonClient, asSystem, signedIn, unusedAdmissionNumber } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Lead search and the lead list, through the lead module against local
// Supabase. The local database keeps every lead earlier runs made, so each
// test names its own leads with a token nobody else uses, and checks only
// what holds however many other leads exist.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function token() {
  // Ten random letters, so no Admission Number, other test's name or earlier
  // run's lead contains it.
  return `Srch${Array.from(randomBytes(10), (byte) => String.fromCharCode(97 + (byte % 26))).join("")}`
}

async function makeLead(fullName: string) {
  const staff = await signedIn(ADMISSIONS)
  const created = await createLead(staff, {
    guardian: {
      contact: {
        fullName: "Search Parent",
        relationship: "Father",
        phone: `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`,
      },
    },
    student: { fullName, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Boarding" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`Could not create ${fullName}: ${JSON.stringify(created.error)}`)
  return created.data
}

// Nothing in this slice closes or declines a lead, so tests set the state the
// way a later slice's function would, as the system.
async function setState(leadId: string, state: { status?: LeadStatus; closure?: LeadClosure | null }) {
  await asSystem(async (sql) => {
    // A Declined lead carries its reason (#97).
    if (state.status) {
      await sql.query(
        "update public.leads set status = $2::public.lead_status, declined_reason = case when $2::public.lead_status = 'Declined' then 'School decision'::public.declined_reason end where id = $1",
        [leadId, state.status],
      )
    }
    if (state.closure !== undefined) {
      // A closure mark carries its reason (#98).
      await sql.query(
        "update public.leads set closure = $2::public.lead_closure, closure_reason = case when $2::public.lead_closure is not null then 'Duplicate record'::public.closure_reason end where id = $1",
        [leadId, state.closure],
      )
    }
  })
}

async function search(input: Parameters<typeof searchLeads>[1], person = ADMISSIONS) {
  const result = await searchLeads(await signedIn(person), input)
  if (!result.ok) throw new Error(`Search failed: ${result.error}`)
  return result.data
}

const names = (leads: LeadListItem[]) => leads.map((lead) => lead.studentName)

describe("searching by Admission Number", () => {
  test("finds a closed lead exactly, whatever the filters say", async () => {
    // Hamisi is Archived.
    for (const query of ["ADMSN-90005", "  admsn-90005 ", "90005"]) {
      const found = await search({ query, status: "Applied", closure: "open", page: 1 })
      expect(found.mode).toBe("number")
      expect(found.leads).toEqual([
        {
          id: "1ead0000-0000-4000-8000-000000000005",
          admissionNumber: "ADMSN-90005",
          studentName: "Hamisi Fixture",
          className: "STD 5",
          enrollmentYear: 2027,
          dayOrBoarding: "Day",
          status: "Visited",
          closure: "Archived",
          // Re-applied for (supabase/seeds/30_admission_form.sql).
          returningFamily: true,
          initiallyDeclined: false,
          // Seeded, not brought in by the student import.
          imported: false,
          // An applicant, not a student already at the school (#581).
          currentStudent: false,
          createdAt: expect.any(String),
          // The parent or guardian, for the list's Custodian column (#324).
          custodianName: "Omari Fixture",
        },
      ])
      expect(found.total).toBe(1)
    }
  })

  test("finds a Declined lead, and a number that matches nothing finds nothing", async () => {
    expect(names((await search({ query: "90006", page: 1 })).leads)).toEqual(["Rehema Fixture"])

    // Numbers are random, so any fixed one is some other test's lead sooner
    // or later. This one is free at the moment it is read.
    const none = await search({ query: await unusedAdmissionNumber(), page: 1 })
    expect(none.mode).toBe("number")
    expect(none.leads).toEqual([])
    expect(none.total).toBe(0)
  })
})

describe("searching by name", () => {
  test("matches any part of the name, ignoring case and spacing", async () => {
    const t = token()
    const created = await makeLead(`${t} Amina Juma`)

    for (const query of [`${t} amina juma`, `  ${t.toUpperCase()}   AMINA  `, `${t}  aMINA   JUMA`]) {
      const found = await search({ query, page: 1 })
      expect(found.mode, query).toBe("name")
      expect(found.leads.map((lead) => lead.id), query).toContain(created.leadId)
    }

    // Part of the name, from the middle.
    const middle = await search({ query: `${t.slice(2)} amina ju`, page: 1 })
    expect(middle.leads.map((lead) => lead.id)).toEqual([created.leadId])
  })

  test("lists leads without a closure mark first, Declined among them by name, then closed leads, badged", async () => {
    const t = token()
    const echo = await makeLead(`${t} Echo`)
    const alpha = await makeLead(`${t} Alpha`)
    const charlie = await makeLead(`${t} Charlie`)
    const bravo = await makeLead(`${t} Bravo`)
    const delta = await makeLead(`${t} Delta`)
    await setState(bravo.leadId, { status: "Declined" })
    await setState(charlie.leadId, { closure: "Archived" })
    await setState(delta.leadId, { closure: "Inactive" })

    // The filters are for the list; a name search ignores them.
    const found = await search({ query: t.toLowerCase(), status: "Applied", closure: "open", page: 1 })
    expect(found.leads.map((lead) => [lead.studentName, lead.status, lead.closure])).toEqual([
      [`${t} Alpha`, "Visited", null],
      [`${t} Bravo`, "Declined", null],
      [`${t} Echo`, "Visited", null],
      [`${t} Delta`, "Visited", "Inactive"],
      [`${t} Charlie`, "Visited", "Archived"],
    ])
    expect(found.total).toBe(5)
    expect(new Set(found.leads.map((lead) => lead.id))).toEqual(
      new Set([alpha, bravo, charlie, delta, echo].map((lead) => lead.leadId)),
    )
  })
})

describe("the lead list, with no search term", () => {
  test("shows leads without a closure mark, newest first", async () => {
    const t = token()
    const archived = await makeLead(`${t} Archived`)
    await setState(archived.leadId, { closure: "Archived" })
    const older = await makeLead(`${t} Older`)
    const newer = await makeLead(`${t} Newer`)

    for (const query of [undefined, "", "   "]) {
      const list = await search({ query, page: 1 })
      expect(list.mode).toBe("list")
      expect(list.leads.every((lead) => lead.closure === null)).toBe(true)
      const ids = list.leads.map((lead) => lead.id)
      expect(ids).not.toContain(archived.leadId)
      expect(ids.indexOf(newer.leadId)).toBeGreaterThanOrEqual(0)
      expect(ids.indexOf(newer.leadId)).toBeLessThan(ids.indexOf(older.leadId))
      const times = list.leads.map((lead) => Date.parse(lead.createdAt))
      expect(times).toEqual([...times].sort((a, b) => b - a))
    }
  })

  test("filters by closure mark and by status", async () => {
    const t = token()
    const open = await makeLead(`${t} Open`)
    const inactive = await makeLead(`${t} Inactive`)
    const archived = await makeLead(`${t} Archived`)
    const declined = await makeLead(`${t} Declined`)
    // Enrolled, which only this test sets, keeps the list short enough that
    // these leads are on the first page.
    for (const lead of [open, inactive, archived]) await setState(lead.leadId, { status: "Enrolled" })
    await setState(inactive.leadId, { closure: "Inactive" })
    await setState(archived.leadId, { closure: "Archived" })
    await setState(declined.leadId, { status: "Declined" })

    const ids = async (input: Parameters<typeof searchLeads>[1]) => {
      const list = await search(input)
      return { ids: list.leads.map((lead) => lead.id), leads: list.leads }
    }

    const byDefault = await ids({ status: "Enrolled", page: 1 })
    expect(byDefault.ids).toContain(open.leadId)
    expect(byDefault.ids).not.toContain(inactive.leadId)
    expect(byDefault.ids).not.toContain(archived.leadId)
    expect(byDefault.leads.every((lead) => lead.status === "Enrolled" && lead.closure === null)).toBe(true)

    const onlyInactive = await ids({ status: "Enrolled", closure: "Inactive", page: 1 })
    expect(onlyInactive.ids).toContain(inactive.leadId)
    expect(onlyInactive.leads.every((lead) => lead.closure === "Inactive")).toBe(true)

    const onlyArchived = await ids({ status: "Enrolled", closure: "Archived", page: 1 })
    expect(onlyArchived.ids).toContain(archived.leadId)
    expect(onlyArchived.leads.every((lead) => lead.closure === "Archived")).toBe(true)

    const all = await ids({ status: "Enrolled", closure: "all", page: 1 })
    for (const lead of [open, inactive, archived]) expect(all.ids).toContain(lead.leadId)

    const declinedList = await ids({ status: "Declined", page: 1 })
    expect(declinedList.ids).toContain(declined.leadId)
    expect(declinedList.leads.every((lead) => lead.status === "Declined")).toBe(true)

    const visited = await ids({ status: "Visited", closure: "all", page: 1 })
    expect(visited.leads.every((lead) => lead.status === "Visited")).toBe(true)
  })
})

describe("who may search", () => {
  test("an Accountant and an Admissions Manager can search", async () => {
    for (const person of [ACCOUNTANT, MANAGER]) {
      expect(names((await search({ query: "90002", page: 1 }, person)).leads)).toEqual(["Baraka Fixture"])
      expect(names((await search({ query: "Baraka Fixture", page: 1 }, person)).leads)).toContain("Baraka Fixture")
    }
  })

  test("someone signed out finds nothing", async () => {
    for (const query of ["90002", "Fixture", undefined]) {
      const result = await searchLeads(anonClient(), { query, page: 1 })
      expect(result.ok && result.data.leads, String(query)).toEqual([])
    }
  })
})
