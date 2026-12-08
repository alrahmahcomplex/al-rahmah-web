import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import type { AdmissionChild, AdmissionForm, AdmissionParent } from "@/lib/admission-form"
import { admissionYears } from "@/lib/admission-form"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { applyReApplicationField } from "@/lib/services/re-application-apply"
import { getReApplication } from "@/lib/services/re-applications"

import { asSystem, inRolledBackTransaction, secretClient, signedIn, unusedAdmissionNumber } from "../support/db"
import { ADMISSIONS } from "../support/fixtures"

// A Discount code the Admission form sends for a child already on file (#84),
// against local Supabase. The code stays on the Re-application and never
// reaches the lead from the form; staff Apply it through the lead's Referral
// code rules. Each test makes its own leads, with invented names and numbers
// clear of the seeded +255 700 000 xxx fixtures.

const [, nextYear] = admissionYears()

// The seeded agents (supabase/seeds/40_agents.sql).
const PENDING_CODE = "ZNM-401"
const APPROVED_CODE = "BJN-402"

function phone() {
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  return `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

const stored = (local: string) => `+255${local.slice(1)}`

type OnFile = { id: string; studentName: string; parent: AdmissionParent }

// A Visited lead already on file, written as the system actor, with an
// optional Referral code and closure mark.
async function onFile({ referralCode = null, closure = null }: { referralCode?: string | null; closure?: "Archived" | null } = {}) {
  const parent: AdmissionParent = { fullName: "Mama Punguzo", relationship: "Mother", phone: phone() }
  const studentName = `Mtoto Punguzo ${randomUUID().slice(0, 8)}`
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
         status, closure, closure_reason, visit_date, guardian_contact_id, referral_code, custodian_relationship
       ) values ($1, $2, 'STD 3', $3, 'Day', 'Visited', $4, $5, '2026-09-01', $6, $7, 'Mother') returning id`,
      [
        admissionNumber,
        studentName,
        nextYear,
        closure,
        closure ? "No longer pursuing admission" : null,
        contact.rows[0].id,
        referralCode,
      ],
    )
    return lead.rows[0].id
  })
  return { id, studentName, parent } satisfies OnFile
}

const sameChild = (lead: OnFile): AdmissionChild => ({
  fullName: lead.studentName,
  className: "STD 3",
  enrollmentYear: nextYear,
  dayOrBoarding: "Day",
})

const newChild = (): AdmissionChild => ({
  fullName: `Mtoto Mpya ${randomUUID().slice(0, 8)}`,
  className: "KG 2",
  enrollmentYear: nextYear,
  dayOrBoarding: "Boarding",
})

function form(parent: AdmissionParent, children: AdmissionChild[], discountCode?: string): AdmissionForm {
  return { submissionKey: randomUUID(), parent, children, discountCode, noticeVersion: discountCode ? "form_v2" : undefined }
}

async function leadCode(id: string): Promise<{ referral_code: string | null; referral_notice_version: string | null }> {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query("select referral_code, referral_notice_version from public.leads where id = $1", [id])).rows[0],
  )
}

async function leadNamed(name: string): Promise<string> {
  return inRolledBackTransaction(
    async (sql) => (await sql.query<{ id: string }>("select id from public.leads where student_name = $1", [name])).rows[0].id,
  )
}

// The one re-application on a lead, as staff read it.
async function onlyReApplication(leadId: string) {
  const id = await inRolledBackTransaction(
    async (sql) => (await sql.query<{ id: string }>("select id from public.re_applications where lead_id = $1", [leadId])).rows,
  )
  expect(id).toHaveLength(1)
  const read = await getReApplication(await signedIn(ADMISSIONS), id[0].id)
  if (!read.ok) throw new Error(read.error)
  return read.data
}

// The form sends `lead`'s child again, with `code`, and the re-application it
// records.
async function reApplyWith(lead: OnFile, code: string | undefined) {
  const sent = await submitAdmissionForm(secretClient(), form(lead.parent, [sameChild(lead)], code))
  expect(sent.ok).toBe(true)
  return onlyReApplication(lead.id)
}

describe("a Discount code sent for a child already on file", () => {
  test("on one form, a new child's lead gets the code and a matched child's lead does not", async () => {
    const lead = await onFile()
    const fresh = newChild()

    const sent = await submitAdmissionForm(secretClient(), form(lead.parent, [fresh, sameChild(lead)], APPROVED_CODE))
    expect(sent.ok).toBe(true)

    expect(await leadCode(await leadNamed(fresh.fullName))).toEqual({
      referral_code: APPROVED_CODE,
      referral_notice_version: "form_v2",
    })
    expect(await leadCode(lead.id)).toEqual({ referral_code: null, referral_notice_version: null })
    const entry = await onlyReApplication(lead.id)
    expect(entry.submitted.discountCode).toBe(APPROVED_CODE)
    expect(entry.differingFields).toEqual(["discount_code"])
  })
})

describe("Apply on a re-application's Discount code", () => {
  test("puts a recognised code on the lead, as the staff member's Referral code", async () => {
    const lead = await onFile({ referralCode: PENDING_CODE })
    const entry = await reApplyWith(lead, APPROVED_CODE)

    expect(await applyReApplicationField(await signedIn(ADMISSIONS), entry.id, "discount_code")).toEqual({ ok: true, data: null })

    expect(await leadCode(lead.id)).toEqual({ referral_code: APPROVED_CODE, referral_notice_version: "staff_reminder" })
    expect((await onlyReApplication(lead.id)).leadReferralCode).toBe(APPROVED_CODE)
  })
})
