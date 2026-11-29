import { randomBytes, randomInt } from "node:crypto"

import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { scheduleFollowUp } from "@/lib/services/follow-ups"
import { registerForInterview } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import { SEARCH_AREAS, SEARCH_AREA_ROWS, searchStaffApp, type SearchArea } from "@/lib/services/staff-search"

import { anonClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"

// The top bar search's service (prototype KiK2z8WYtqW3ujuhKijF5u v5) against
// local Supabase. The database keeps every lead earlier runs made, so the
// students here carry a token no other name holds, and each check holds
// however many other rows exist.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// Ten random letters after a fixed start, so no other name or number holds it.
const token = `Gs${Array.from(randomBytes(10), (byte) => String.fromCharCode(97 + (byte % 26))).join("")}`

type Made = { leadId: string; admissionNumber: string }
let interviewed: Made
let followedUp: Made

async function makeLead(fullName: string, enrollmentYear: number): Promise<Made> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Search Parent", relationship: "Mother", phone: `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName, className: "FORM 1", enrollmentYear, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`Could not create ${fullName}: ${JSON.stringify(created.error)}`)
  return created.data
}

beforeAll(async () => {
  interviewed = await makeLead(`${token} Amina Said`, thisYear + 1)
  followedUp = await makeLead(`Juma ${token} Bakari`, thisYear + 2)
  const admissions = await signedIn(ADMISSIONS)
  const registered = await registerForInterview(admissions, interviewed.leadId)
  if (!registered.ok) throw new Error(`Could not register: ${registered.error}`)
  const planned = await scheduleFollowUp(admissions, followedUp.leadId, { dueOn: today, note: "Call about the interview day" })
  if (!planned.ok) throw new Error(`Could not plan a follow-up: ${JSON.stringify(planned.error)}`)
})

// The Manager manages Admissions Staff (supabase/seeds/00_base.sql).
const ADMISSIONS_STAFF_ROLE = "7e000000-0000-4000-8000-000000000001"
const MANAGES: Record<string, readonly string[]> = { [MANAGER.email]: [ADMISSIONS_STAFF_ROLE] }

async function search(person: FixtureStaff, query: string, areas: readonly SearchArea[] = SEARCH_AREAS) {
  const found = await searchStaffApp(await signedIn(person), query, { areas, today, managedRoles: MANAGES[person.email] ?? [] })
  if (!found.ok) throw new Error(`The search failed: ${found.error}`)
  return found.data
}

describe("students", () => {
  test("every word typed starts a part of the name, in any order, newest Enrollment year first", async () => {
    const found = await search(ADMISSIONS, `${token.toUpperCase()}`, ["applicants"])
    expect(found.applicants?.count).toBe(2)
    expect(found.applicants?.rows.map((row) => row.leadId)).toEqual([followedUp.leadId, interviewed.leadId])

    const both = await search(ADMISSIONS, `amina ${token}`, ["applicants"])
    expect(both.applicants?.rows.map((row) => row.leadId)).toEqual([interviewed.leadId])

    // Inside a word is not the start of one.
    const inside = await search(ADMISSIONS, token.slice(3), ["applicants"])
    expect(inside.applicants?.rows.map((row) => row.leadId)).not.toContain(interviewed.leadId)
  })

  test("Admission Number digits find the student from the start of the number", async () => {
    const digits = interviewed.admissionNumber.replace(/\D/g, "").replace(/^0+/, "")
    const found = await search(ADMISSIONS, digits, ["applicants"])
    expect(found.applicants?.rows.map((row) => row.leadId)).toContain(interviewed.leadId)
    const typed = await search(ADMISSIONS, interviewed.admissionNumber.toLowerCase(), ["applicants"])
    expect(typed.applicants?.rows.map((row) => row.leadId)).toEqual([interviewed.leadId])
  })

  test("a student shows again under Interviews and Follow-ups when they have them", async () => {
    const found = await search(ADMISSIONS, token, ["applicants", "interviews", "follow-ups"])
    expect(found.interviews?.rows.map((row) => row.student.leadId)).toEqual([interviewed.leadId])
    expect(found.interviews?.rows[0]).toMatchObject({ year: thisYear + 1, result: null })
    expect(found["follow-ups"]?.rows).toEqual([
      expect.objectContaining({ kind: "follow_up", dueOn: today, overdue: false, note: "Call about the interview day", student: expect.objectContaining({ leadId: followedUp.leadId }) }),
    ])
  })

  test("returns a few rows an area, with how many match", async () => {
    const found = await search(ADMISSIONS, "a", ["applicants"])
    expect(found.applicants!.rows.length).toBeLessThanOrEqual(SEARCH_AREA_ROWS)
    expect(found.applicants!.count).toBeGreaterThanOrEqual(found.applicants!.rows.length)
  })
})

describe("the other areas", () => {
  test("an agent by code without its hyphen, by name, or by phone", async () => {
    for (const typed of ["znm401", "ZNM 401", "zawadi neema", "0700 000 401"]) {
      const found = await search(ADMISSIONS, typed, ["agents"])
      expect(found.agents?.rows.map((row) => row.code), typed).toContain("ZNM-401")
    }
  })

  test("the Fee schedule's bands and the Seats' streams by class", async () => {
    const found = await search(ACCOUNTANT, "std 6", ["fees", "seats"])
    expect(found.fees?.rows.length).toBeGreaterThan(0)
    expect(new Set(found.fees?.rows.map((row) => row.band))).toEqual(new Set(["primary_upper"]))
    const years = found.fees!.rows.map((row) => row.year)
    expect(years).toEqual([...years].sort((a, b) => b - a))
    for (const row of found.seats?.rows ?? []) expect(row.className).toBe("STD 6")
  })

  test("Staff and roles: only the people the caller manages, and the roles", async () => {
    const manager = await search(MANAGER, "test", ["roles"])
    const people = manager.roles!.rows.filter((row) => row.kind === "person").map((row) => row.name)
    expect(people).toContain("Test Admissions")
    // The Manager manages Admissions Staff only; row-level security keeps the Accountant out,
    // and their own record, in a role they don't manage, has no row to open.
    expect(people).not.toContain("Test Accountant")
    expect(people).not.toContain("Test Manager")

    const roles = await search(MANAGER, "accountant", ["roles"])
    expect(roles.roles?.rows).toContainEqual(expect.objectContaining({ kind: "role", name: "Accountant" }))
  })
})

describe("row-level security", () => {
  test("someone signed out finds no student, interview, follow-up or agent", async () => {
    const found = await searchStaffApp(anonClient(), token, { areas: ["applicants", "interviews", "follow-ups", "agents"], today })
    if (found.ok) {
      expect(found.data.applicants?.count ?? 0).toBe(0)
      expect(found.data.interviews?.count ?? 0).toBe(0)
      expect(found.data["follow-ups"]?.count ?? 0).toBe(0)
      expect(found.data.agents?.count ?? 0).toBe(0)
    }
  })

  test("reads only the areas it is asked for", async () => {
    const found = await search(ADMISSIONS, token, ["interviews"])
    expect(Object.keys(found)).toEqual(["interviews"])
    expect(await search(ADMISSIONS, "   ")).toEqual({})
  })
})
