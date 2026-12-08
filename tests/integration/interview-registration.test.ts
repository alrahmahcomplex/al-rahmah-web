import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { registerForInterview } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"

import {
  asSystem,
  createThrowawayStaff,
  inRolledBackTransaction,
  secretClient,
  signedIn,
} from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"
import { claimInterviewSerialYear } from "../support/interview-serial-years"

// Registering a lead for interview through the interview module, against
// local Supabase. Each test makes its own leads; the seeded ones are only
// read or refused.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// Slice 2's seeded closed leads.
const ARCHIVED = "1ead0000-0000-4000-8000-000000000005"
const DECLINED = "1ead0000-0000-4000-8000-000000000006"
// Slice 5's seeded registration: S/N 1 for 2027.
const REGISTERED = "1ead0000-0000-4000-8000-000000000501"

async function rows<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

// A lead of the test's own, Visited by default (a walk-in) or Applied (the
// Admission form).
async function newLead(start: "walk-in" | "admission-form" = "walk-in"): Promise<string> {
  // A walk-in is created on a staff session; the Admission form with the
  // secret key, as the public form does.
  const creator = start === "walk-in" ? await signedIn(ADMISSIONS) : secretClient()
  const created = await createLead(creator, {
    guardian: {
      // A leading 6 keeps it clear of the seeded 700 000 numbers and of the
      // other test files' 07 numbers.
      contact: { fullName: "Interview Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Candidate ${randomUUID().slice(0, 8)}`, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: start === "walk-in" ? { kind: "walk-in", visitDate: today } : { kind: "admission-form" },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

async function moveToYear(leadIds: string[], year: number) {
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = any($1)", [leadIds, year]))
}

async function interviewsOf(leadId: string) {
  return rows<{ serial_number: number; serial_year: number }>(
    "select serial_number, serial_year from public.interviews where lead = $1 order by registered_at",
    [leadId],
  )
}

describe("registering a lead for interview", () => {
  test("staff registering different leads at once get distinct, consecutive S/Ns", async () => {
    const leads = await Promise.all(Array.from({ length: 6 }, () => newLead()))
    // A year held so no other test registers in it meanwhile.
    const claim = await claimInterviewSerialYear()
    try {
      await moveToYear(leads, claim.year)
      const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

      const results = await Promise.all(leads.map((lead, i) => registerForInterview(i % 2 ? one : other, lead)))
      const numbers = results.map((result) => (result.ok ? result.data.serialNumber : null)).sort((a, b) => a! - b!)
      expect(numbers).toEqual(Array.from({ length: 6 }, (_, i) => claim.nextSerial + i))
    } finally {
      await claim.release()
    }
  })

  test("two staff registering the same lead at once register it once", async () => {
    const lead = await newLead()
    const [one, other] = await Promise.all([signedIn(ADMISSIONS), signedIn(MANAGER)])

    const results = await Promise.all([registerForInterview(one, lead), registerForInterview(other, lead)])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: "already_registered" }])
    expect(await interviewsOf(lead)).toHaveLength(1)
  })

  test("refuses an Enrolled lead", async () => {
    const lead = await newLead()
    await asSystem((sql) => sql.query("update public.leads set status = 'Enrolled' where id = $1", [lead]))

    expect(await registerForInterview(await signedIn(ADMISSIONS), lead)).toEqual({ ok: false, error: "lead_enrolled" })
    expect(await interviewsOf(lead)).toEqual([])
  })

  test("refuses the seeded Declined and Archived leads as closed", async () => {
    const staff = await signedIn(ADMISSIONS)
    for (const lead of [DECLINED, ARCHIVED]) {
      expect(await registerForInterview(staff, lead), lead).toEqual({ ok: false, error: "lead_closed" })
      expect(await interviewsOf(lead), lead).toEqual([])
    }
  })

  test("nobody can change an S/N or its year afterwards, even as the database owner", async () => {
    await expect(
      asSystem((sql) => sql.query("update public.interviews set serial_number = serial_number + 100 where lead = $1", [REGISTERED])),
    ).rejects.toThrow("interview_registration_locked")
    await expect(
      asSystem((sql) => sql.query("update public.interviews set serial_year = 2030 where lead = $1", [REGISTERED])),
    ).rejects.toThrow("interview_registration_locked")
  })
})

describe("who may register a lead for interview", () => {
  test("a role that may view and edit leads but not record interviews is refused", async () => {
    const lead = await newLead()
    const viewer = await createThrowawayStaff(["leads.view", "leads.edit", "visits.record"])
    expect(await registerForInterview(await signedIn(viewer), lead)).toEqual({ ok: false, error: "forbidden" })
    expect(await interviewsOf(lead)).toEqual([])
  })
})
