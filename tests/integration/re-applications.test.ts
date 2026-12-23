import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import type { AdmissionChild, AdmissionForm, AdmissionParent } from "@/lib/admission-form"
import { admissionYears } from "@/lib/admission-form"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { listReApplications, RE_APPLICATIONS_PER_PAGE, type ReApplicationFilter } from "@/lib/services/re-applications"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn, unusedAdmissionNumber } from "../support/db"
import { MANAGER } from "../support/fixtures"

// Re-applications (#76): an Admission form child who is already on file,
// against local Supabase. Each test makes its own leads, with invented names
// and numbers clear of the seeded +255 700 000 xxx fixtures, so recording a
// re-application never flags a seeded lead.

const [, nextYear] = admissionYears()

function phone() {
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  return `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

// The +255 form the database stores a 07... number as.
const stored = (local: string) => `+255${local.slice(1)}`

type Status = "Applied" | "Visited" | "Interviewed" | "Enrolled" | "Declined"
type Closure = "Inactive" | "Archived" | null

type OnFile = {
  id: string
  admissionNumber: string
  studentName: string
  parent: AdmissionParent
}

// A lead already on file, written straight into the database as the system
// actor, in any status and closure mark: Visited, Mother, STD 3, Day.
async function onFile(status: Status = "Visited", closure: Closure = null): Promise<OnFile> {
  const parent: AdmissionParent = { fullName: "Mama Marudio", relationship: "Mother", phone: phone() }
  const studentName = `Mtoto Marudio ${randomUUID().slice(0, 8)}`
  const admissionNumber = await unusedAdmissionNumber()
  const id = await asSystem(async (sql) => {
    const contact = await sql.query<{ id: string }>(
      `insert into public.guardian_contacts (full_name, phone, origin)
       values ($1, $2, 'admission_form') returning id`,
      [parent.fullName, stored(parent.phone)],
    )
    const lead = await sql.query<{ id: string }>(
      `insert into public.leads (
         admission_number, student_name, class_name, enrollment_year, day_or_boarding,
         status, closure, closure_reason, visit_date, guardian_contact_id, declined_reason, status_before_decline,
         custodian_relationship
       ) values ($1, $2, 'STD 3', $3, 'Day', $4, $5, $6, $7, $8, $9, $10, 'Mother') returning id`,
      [
        admissionNumber,
        studentName,
        nextYear,
        status,
        closure,
        // A closure mark always carries its reason (#98).
        closure === null ? null : "No longer pursuing admission",
        status === "Applied" ? null : "2026-09-01",
        contact.rows[0].id,
        status === "Declined" ? "Family changed plans" : null,
        status === "Declined" ? "Visited" : null,
      ],
    )
    return lead.rows[0].id
  })
  return { id, admissionNumber, studentName, parent }
}

// The same child as `lead`, as a parent would send it again.
function sameChild(lead: OnFile, overrides: Partial<AdmissionChild> = {}): AdmissionChild {
  return { fullName: lead.studentName, className: "STD 3", enrollmentYear: nextYear, dayOrBoarding: "Day", ...overrides }
}

function newChild(): AdmissionChild {
  return { fullName: `Mtoto Mpya ${randomUUID().slice(0, 8)}`, className: "KG 2", enrollmentYear: nextYear, dayOrBoarding: "Boarding" }
}

function form(parent: AdmissionParent, children: AdmissionChild[]): AdmissionForm {
  return { submissionKey: randomUUID(), parent, children }
}

// The lead's row as the database owner sees it.
async function leadRow(id: string): Promise<Record<string, unknown>> {
  return inRolledBackTransaction(async (sql) => (await sql.query("select * from public.leads where id = $1", [id])).rows[0])
}

async function reApplications(leadId: string): Promise<Record<string, unknown>[]> {
  return inRolledBackTransaction(
    async (sql) => (await sql.query("select * from public.re_applications where lead_id = $1 order by received_at", [leadId])).rows,
  )
}

async function leadsNamed(name: string): Promise<{ id: string }[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query("select id from public.leads where student_name = $1", [name])).rows)
}

describe("a child already on file", () => {
  test("is recorded as a re-application on a Archived lead, which keeps its details", async () => {
    const lead = await onFile("Visited", "Archived")
    const before = await leadRow(lead.id)

    // Same child and phone; a new class, a new parent name and a WhatsApp number.
    const whatsapp = phone()
    const sent = form({ ...lead.parent, fullName: "Mama M. Marudio", whatsapp }, [sameChild(lead, { className: "STD 4" })])
    const result = await submitAdmissionForm(secretClient(), sent)
    expect(result).toEqual({ ok: true, data: [{ fullName: lead.studentName, admissionNumber: lead.admissionNumber }] })

    const after = await leadRow(lead.id)
    expect(after).toEqual({ ...before, returning_family_reapplied: true })
    expect(await leadsNamed(lead.studentName)).toHaveLength(1)

    const [row, ...more] = await reApplications(lead.id)
    expect(more).toHaveLength(0)
    expect(row).toMatchObject({
      submission_key: sent.submissionKey,
      contact_name: "Mama M. Marudio",
      relationship: "Mother",
      relationship_description: null,
      phone_as_sent: lead.parent.phone,
      phone: stored(lead.parent.phone),
      whatsapp_as_sent: whatsapp,
      whatsapp: stored(whatsapp),
      student_name: lead.studentName,
      class_name: "STD 4",
      enrollment_year: nextYear,
      day_or_boarding: "Day",
      differing_fields: ["class_name", "contact_name", "whatsapp"],
      reviewed_at: null,
      reviewed_by: null,
    })
  })
})

describe("sending the same form again", () => {
  test("twice at once records one re-application", async () => {
    const lead = await onFile()
    const sent = form(lead.parent, [sameChild(lead)])
    const [a, b] = await Promise.all([submitAdmissionForm(secretClient(), sent), submitAdmissionForm(secretClient(), sent)])
    expect(a.ok).toBe(true)
    expect(b).toEqual(a)
    expect(await reApplications(lead.id)).toHaveLength(1)
  })

  test("edited, after a re-application, gets it back as already sent and writes nothing", async () => {
    const lead = await onFile()
    const sent = form(lead.parent, [sameChild(lead)])
    const first = await submitAdmissionForm(secretClient(), sent)
    if (!first.ok) throw new Error("setup failed")

    const edited = { ...sent, children: [sameChild(lead, { className: "STD 5" }), newChild()] }
    expect(await submitAdmissionForm(secretClient(), edited)).toEqual({
      ok: false,
      error: { kind: "already-sent", children: first.data, complete: true },
    })
    expect(await reApplications(lead.id)).toHaveLength(1)
    expect(await leadsNamed(edited.children[1].fullName)).toHaveLength(0)
  })
})

describe("the closed lead guard's re-application path", () => {
  test("lets a closed lead take the re-applied cause and nothing else", async () => {
    const lead = await onFile("Visited", "Archived")
    const answers = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const attempt = async (statement: string) => {
        await sql.query("savepoint each")
        try {
          await sql.query("select public.set_lead_lifecycle_override('re_application')")
          await sql.query(statement, [lead.id])
          return null
        } catch (error) {
          return (error as Error).message
        } finally {
          await sql.query("rollback to savepoint each")
        }
      }
      return {
        flag: await attempt("update public.leads set returning_family_reapplied = true where id = $1"),
        flagAndClass: await attempt("update public.leads set returning_family_reapplied = true, class_name = 'STD 1' where id = $1"),
        reopen: await attempt("update public.leads set closure = null where id = $1"),
        unflag: await attempt("update public.leads set returning_family_reapplied = false where id = $1"),
      }
    })
    expect(answers).toEqual({ flag: null, flagAndClass: "lead_closed", reopen: "lead_closed", unflag: "lead_closed" })
  })
})

describe("searching the list (#726)", () => {
  // A lead with `count` re-applications, the first `reviewed` of them reviewed.
  // Its own made-up last name, so a search finds only this test's rows.
  async function reApplied({ count = 1, reviewed = 0, className = "STD 3" }: { count?: number; reviewed?: number; className?: string } = {}) {
    const lead = await onFile()
    const last = `Tafuta${randomUUID().replaceAll("-", "").slice(0, 10)}`
    const studentName = `Zuhura Marudio ${last}`
    await asSystem(async (sql) => {
      await sql.query("update public.leads set student_name = $2, class_name = $3 where id = $1", [lead.id, studentName, className])
      await sql.query(
        `insert into public.re_applications
           (lead_id, submission_key, contact_name, relationship, phone, phone_as_sent, student_name, class_name, enrollment_year, day_or_boarding, reviewed_at, reviewed_by)
         select $1, gen_random_uuid(), 'Mama Marudio', 'Mother', $2, $3, $4, $5, $6, 'Day',
           case when n <= $8 then now() end, case when n <= $8 then $9::uuid end
         from generate_series(1, $7::int) as n`,
        [lead.id, stored(lead.parent.phone), lead.parent.phone, studentName, className, nextYear, count, reviewed, MANAGER.id],
      )
    })
    return { ...lead, last }
  }

  async function search(client: Awaited<ReturnType<typeof signedIn>>, q: string, filter: ReApplicationFilter = "unreviewed", page = 1) {
    const result = await listReApplications(client, { filter, q, page })
    if (!result.ok) throw new Error(`the search ${q} failed`)
    return result.data
  }

  test("finds the student by any part of the name or by Admission Number, whatever the case, in each filter", async () => {
    const [lead, manager] = await Promise.all([reApplied({ count: 3, reviewed: 1 }), signedIn(MANAGER)])
    const digits = lead.admissionNumber.replace(/\D/g, "").replace(/^0+/, "")

    for (const q of [lead.last, `  ${lead.last.slice(0, 12).toUpperCase()} `, `${lead.last.toLowerCase()} zuh`, lead.admissionNumber.toLowerCase(), `zuhura ${digits}`]) {
      const waiting = await search(manager, q)
      expect(waiting.reApplications.map((row) => row.leadId), q).toEqual([lead.id, lead.id])
      expect(waiting).toMatchObject({ total: 2, page: 1, pageCount: 1 })
      const reviewed = await search(manager, q, "reviewed")
      expect(reviewed.reApplications.map((row) => row.leadId), q).toEqual([lead.id])
      expect(reviewed.total).toBe(1)
    }
    expect(await search(manager, `${lead.last}x`)).toEqual({ reApplications: [], total: 0, page: 1, pageCount: 1 })
  })

  test("takes special characters as text: no error, no wildcard, no filter of their own", async () => {
    const [lead, manager] = await Promise.all([reApplied(), signedIn(MANAGER)])

    for (const q of ["%", "_", "*", "\\", ",", "()", '"', "%_*\\,()\"", "\u0000"]) {
      expect((await search(manager, q)).total, q).toBe(0)
    }
    // Only the last name is unique, so a character read as a wildcard would find this lead.
    for (const wild of ["%", "_", "*", "."]) {
      expect((await search(manager, `${lead.last.slice(0, 6)}${wild}${lead.last.slice(7)}`)).total, wild).toBe(0)
    }
    for (const q of [`${lead.last}"),id.not.is.(null`, `${lead.last}),or(id.not.is.null`, `x,id.not.is.null`]) {
      expect((await search(manager, q)).total, q).toBe(0)
    }
    // Around a name they are left out.
    expect((await search(manager, `(${lead.last}), %`)).total).toBe(1)
  })

  test("counts and pages only the matches, and a page past the last still says how many there are", async () => {
    const count = RE_APPLICATIONS_PER_PAGE + 1
    const [lead, manager] = await Promise.all([reApplied({ count }), signedIn(MANAGER)])

    const first = await search(manager, lead.last)
    expect(first).toMatchObject({ total: count, page: 1, pageCount: 2 })
    expect(first.reApplications).toHaveLength(RE_APPLICATIONS_PER_PAGE)
    const second = await search(manager, lead.last, "unreviewed", 2)
    expect(second.reApplications).toHaveLength(1)
    expect(new Set([...first.reApplications, ...second.reApplications].map((row) => row.id)).size).toBe(count)

    expect(await search(manager, lead.last, "unreviewed", 9)).toEqual({ reApplications: [], total: count, page: 9, pageCount: 2 })
  })

  test("never shows staff of one school a re-application of the other, by name or Admission Number", async () => {
    const [primary, secondary] = await Promise.all([reApplied(), reApplied({ className: "FORM 2" })])
    const staff = await createThrowawayStaff(["leads.view", "school.primary"])
    const [client, manager] = await Promise.all([signedIn(staff), signedIn(MANAGER)])

    for (const q of [secondary.last, secondary.admissionNumber]) {
      expect((await search(manager, q)).total, q).toBe(1)
      expect(await search(client, q), q).toEqual({ reApplications: [], total: 0, page: 1, pageCount: 1 })
    }
    expect((await search(client, primary.last)).reApplications.map((row) => row.leadId)).toEqual([primary.id])
    // A search of both finds only their own school's.
    const both = await search(client, "zuhura tafuta")
    expect(both.reApplications.map((row) => row.leadId)).not.toContain(secondary.id)
  })
})
