import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, onTestFinished, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionYears, type AdmissionChild, type AdmissionForm, type AdmissionParent } from "@/lib/admission-form"
import { fatherFullName, personFullName, studentFullName, type StudentNameParts } from "@/lib/names"
import { tanzaniaToday } from "@/lib/school-calendar"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { previewFatherNameChange } from "@/lib/services/lead-details"
import { createLead, type LeadClass } from "@/lib/services/leads"
import { applyReApplicationFatherName, reApplicationFather } from "@/lib/services/re-application-apply"
import { linkSibling } from "@/lib/services/sibling-groups"

import { anonClient, asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { claimFeeYear } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// The father's full name on a Re-application (#421): it differs when the form
// sends a name the lead does not hold, and Apply asks before a name that
// would take the child out of the sibling count. Every name and number is
// made up for the test.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))
const [, nextYear] = admissionYears()

// A leading 066 keeps it clear of the seeded numbers and the other suites.
const phone = () => `066${String(randomInt(0, 10_000_000)).padStart(7, "0")}`
// A word of letters only, so the Father's name check reads it as a name.
const word = () => Array.from({ length: 7 }, () => String.fromCharCode(97 + randomInt(0, 26))).join("")

// ---------------------------------------------------------------------------
// The differing field
// ---------------------------------------------------------------------------

function form(kid: StudentNameParts, parent: AdmissionParent): AdmissionForm {
  const child: AdmissionChild = {
    fullName: studentFullName(kid),
    nameParts: kid,
    className: "KG 2",
    enrollmentYear: nextYear,
    dayOrBoarding: "Day",
  }
  return { submissionKey: randomUUID(), parent, children: [child] }
}

type Sent = { id: string; father_full_name: string | null; differing_fields: string[] }

async function reApplicationsOf(admissionNumber: string): Promise<Sent[]> {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<Sent>(
          `select r.id, r.father_full_name, r.differing_fields from public.re_applications r
           join public.leads l on l.id = r.lead_id where l.admission_number = $1 order by r.received_at`,
          [admissionNumber],
        )
      ).rows,
  )
}

async function sendTwice(kid: StudentNameParts, again: StudentNameParts) {
  // The same parent both times, so only the child's names can differ.
  const parentParts = { firstName: "Saida", middleName: word(), lastName: "Marudio" }
  const parent: AdmissionParent = { fullName: personFullName(parentParts), nameParts: parentParts, relationship: "Mother", phone: phone() }
  const first = await submitAdmissionForm(secretClient(), form(kid, parent))
  if (!first.ok) throw new Error(JSON.stringify(first.error))
  const second = await submitAdmissionForm(secretClient(), form(again, parent))
  if (!second.ok) throw new Error(JSON.stringify(second.error))
  expect(second.data[0].admissionNumber).toBe(first.data[0].admissionNumber)
  return reApplicationsOf(first.data[0].admissionNumber)
}

describe("the father's full name a Re-application sends", () => {
  test("a new middle name differs, though the student's name is the same", async () => {
    const kid = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const changed = { ...kid, fatherMiddle: word() }
    const [sent] = await sendTwice(kid, changed)
    expect(sent).toMatchObject({ father_full_name: fatherFullName(changed), differing_fields: ["father_full_name"] })
  })

  test("the same name differs in nothing", async () => {
    const kid = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const [sent] = await sendTwice(kid, kid)
    expect(sent.differing_fields).toEqual([])
  })

  test("Apply reads the name the family sent, and refuses one that did not differ", async () => {
    const kid = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const changed = { ...kid, fatherMiddle: word() }
    const [differs] = await sendTwice(kid, changed)
    const admissions = await signedIn(ADMISSIONS)
    expect(await reApplicationFather(admissions, differs.id)).toMatchObject({
      ok: true,
      data: { fatherFullName: fatherFullName(changed) },
    })

    const same = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const [matches] = await sendTwice(same, same)
    expect(await reApplicationFather(admissions, matches.id)).toEqual({ ok: false, error: { kind: "not-differing" } })
  })
})

describe("Apply saving the father's full name a Re-application sent", () => {
  test("saves the name the form sent onto the lead", async () => {
    const kid = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const changed = { ...kid, fatherMiddle: word() }
    const [sent] = await sendTwice(kid, changed)
    expect(await applyReApplicationFatherName(await signedIn(ADMISSIONS), sent.id, {})).toEqual({ ok: true, data: null })
    const father = await asSystem(
      async (sql) =>
        (
          await sql.query<{ father: string }>(
            "select l.father_full_name as father from public.leads l join public.re_applications r on r.lead_id = l.id where r.id = $1",
            [sent.id],
          )
        ).rows[0].father,
    )
    expect(father).toBe(fatherFullName(changed))
  })

  test("refuses a name that did not differ on arrival", async () => {
    const kid = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const [sent] = await sendTwice(kid, kid)
    expect(sent.differing_fields).toEqual([])
    expect(await applyReApplicationFatherName(await signedIn(ADMISSIONS), sent.id, {})).toEqual({ ok: false, error: { kind: "not-found" } })
  })

  test("refuses a form marked Not this child, and staff without leads.edit", async () => {
    const kid = { firstName: word(), fatherFirst: word(), fatherMiddle: word(), fatherLast: word() }
    const [sent] = await sendTwice(kid, { ...kid, fatherMiddle: word() })
    expect(await applyReApplicationFatherName(await signedIn(ACCOUNTANT), sent.id, {})).toEqual({ ok: false, error: { kind: "forbidden" } })

    // Marked as Not this child marks it: by name, reviewed, with the new application.
    await asSystem((sql) =>
      sql.query(
        `update public.re_applications r
         set matched_by = 'name', sent_form = '{}'::jsonb, reviewed_at = now(), reviewed_by = s.id,
             not_this_child_at = now(), not_this_child_by = s.id, not_this_child_lead_id = r.lead_id
         from (select id from public.staff_members order by id limit 1) s
         where r.id = $1`,
        [sent.id],
      ),
    )
    expect(await applyReApplicationFatherName(await signedIn(ADMISSIONS), sent.id, {})).toEqual({ ok: false, error: { kind: "not-found" } })
  })
})

// ---------------------------------------------------------------------------
// What saving a name would do, with nothing saved
// ---------------------------------------------------------------------------

// Day fees: KG 1 1,100,000; STD 2 2,000,000.
const AMOUNTS: FeeAmounts = {
  bands: {
    nursery: { day: 1_100_000, boarding: 3_000_000 },
    primary_lower: { day: 2_000_000, boarding: 3_000_000 },
    primary_upper: { day: 2_100_000, boarding: 3_300_000 },
    secondary: { day: 2_800_000, boarding: 4_300_000 },
  },
  split: { first: 40, second: 40, third: 20 },
  dueDates: { first: "2026-11-01", second: "2027-04-01", third: "2027-06-01" },
  minimumDeposit: 300_000,
  preFormOne: { day: 450_000, boarding: 580_000 },
}
const KG1 = 1_100_000

async function yearWithSchedule(): Promise<number> {
  const claim = await claimFeeYear()
  onTestFinished(claim.release)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`)
  return claim.year
}

// A father's name of two words no other test uses.
const father = () => `F${word()} H${word()}`

// A Passed child in `year` whose father's name comes from the student's name.
async function child(year: number, fatherName: string, className: LeadClass): Promise<string> {
  const admissions = await signedIn(ADMISSIONS)
  const created = await createLead(admissions, {
    guardian: { contact: { fullName: `Father Name Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone: phone() } },
    student: { fullName: `Kid${word()} ${fatherName}`, className, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const leadId = created.data.leadId
  const registered = await registerForInterview(admissions, leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const recorded = await recordInterviewResult(admissions, registered.data.interviewId, { interviewDate: today, result: "Passed", score: 80 })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [leadId, year]))
  return leadId
}

// Two siblings on one father: STD 2 pays full, KG 1 gets the 10%.
async function siblings() {
  const year = await yearWithSchedule()
  const name = father()
  const dear = await child(year, name, "STD 2")
  const cheap = await child(year, name, "KG 1")
  const linked = await linkSibling(await signedIn(ADMISSIONS), { leadId: cheap, siblingOfLeadId: dear })
  if (!linked.ok || linked.data.kind !== "linked") throw new Error(`link failed: ${JSON.stringify(linked)}`)
  return { name, dear, cheap }
}

async function stateOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{ father: string | null; source: string | null; basis: string | null }>(
          `select l.father_full_name as father, l.father_full_name_source::text as source, m.basis::text as basis
           from public.leads l left join public.sibling_group_members m on m.lead_id = l.id where l.id = $1`,
          [leadId],
        )
      ).rows[0],
  )
}

describe("previewing a father's name change", () => {
  test("a clearly different name would take the child out of the count, and the fees that change come back; nothing is saved", async () => {
    const { name, cheap } = await siblings()
    const before = await stateOf(cheap)
    expect(before).toMatchObject({ father: name, basis: "matched" })

    const preview = await previewFatherNameChange(await signedIn(MANAGER), cheap, "OMARI JUMA SALIM")
    expect(preview).toEqual({
      ok: true,
      data: { stopsCounting: true, feeRises: true, fees: [{ leadId: cheap, before: KG1 - KG1 / 10, after: KG1 }] },
    })
    expect(await stateOf(cheap)).toEqual(before)
  })

  test("the child who pays full fee stops counting without paying more; the sibling loses the 10%", async () => {
    const { dear, cheap } = await siblings()
    const preview = await previewFatherNameChange(await signedIn(MANAGER), dear, "OMARI JUMA SALIM")
    expect(preview).toEqual({
      ok: true,
      data: { stopsCounting: true, feeRises: false, fees: [{ leadId: cheap, before: KG1 - KG1 / 10, after: KG1 }] },
    })
  })

  test("staff who may not view payments learn whether it stops counting, not the fees", async () => {
    const { cheap } = await siblings()
    const editor = await createThrowawayStaff(["leads.view", "leads.edit"])
    expect(await previewFatherNameChange(await signedIn(editor), cheap, "OMARI JUMA SALIM")).toEqual({
      ok: true,
      data: { stopsCounting: true, feeRises: true, fees: null },
    })
  })

  test("a name close to the group's comes back as the typing-mistake question, nothing saved", async () => {
    const { name, cheap } = await siblings()
    const close = `${name.slice(0, -1)}${name.endsWith("a") ? "b" : "a"}`
    const preview = await previewFatherNameChange(await signedIn(ADMISSIONS), cheap, close)
    expect(preview).toMatchObject({ ok: false, error: { kind: "father-name-question" } })
    expect(await stateOf(cheap)).toMatchObject({ father: name, basis: "matched" })
  })

  test("a child in no sibling group never stops counting", async () => {
    const year = await yearWithSchedule()
    const alone = await child(year, father(), "KG 1")
    expect(await previewFatherNameChange(await signedIn(ADMISSIONS), alone, "OMARI JUMA SALIM")).toEqual({
      ok: true,
      data: { stopsCounting: false, feeRises: false, fees: null },
    })
  })

  test("only staff with leads.edit may ask, and never the anonymous key", async () => {
    const { cheap } = await siblings()
    expect(await previewFatherNameChange(await signedIn(ACCOUNTANT), cheap, "OMARI JUMA SALIM")).toEqual({
      ok: false,
      error: { kind: "forbidden" },
    })
    expect(await previewFatherNameChange(anonClient(), cheap, "OMARI JUMA SALIM")).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await stateOf(cheap)).toMatchObject({ basis: "matched" })
  })
})
