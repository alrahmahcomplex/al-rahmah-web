import { randomInt, randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import type { AdmissionChild, AdmissionForm, AdmissionParent } from "@/lib/admission-form"
import { admissionYears } from "@/lib/admission-form"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { getLead } from "@/lib/services/leads"

import { inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ADMISSIONS } from "../support/fixtures"

// The admission-form service against local Supabase, with the secret key the
// Server Action holds, read back as seeded staff. Each test invents its own
// names and numbers, clear of the seeded +255 700 000 xxx fixtures.

const [, nextYear] = admissionYears()

function phone() {
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  return `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

function parent(overrides: Partial<AdmissionParent> = {}): AdmissionParent {
  return { fullName: "Form Parent", relationship: "Mother", phone: phone(), ...overrides }
}

function child(overrides: Partial<AdmissionChild> = {}): AdmissionChild {
  return { fullName: `Form Pupil ${randomUUID().slice(0, 8)}`, className: "KG 2", enrollmentYear: nextYear, dayOrBoarding: "Boarding", ...overrides }
}

function form(overrides: Partial<AdmissionForm> = {}): AdmissionForm {
  return { submissionKey: randomUUID(), parent: parent(), children: [child()], ...overrides }
}

// The leads holding a student name, read as the database owner.
async function leadsNamed(name: string): Promise<{ id: string }[]> {
  return inRolledBackTransaction(async (sql) =>
    (await sql.query("select id from public.leads where student_name = $1", [name])).rows,
  )
}

describe("the Admission form service", () => {
  test("two sends of the same form at once still create one lead", async () => {
    const sent = form()
    const [a, b] = await Promise.all([submitAdmissionForm(secretClient(), sent), submitAdmissionForm(secretClient(), sent)])

    expect(a.ok && b.ok).toBe(true)
    expect(b).toEqual(a)
    expect(await leadsNamed(sent.children[0].fullName)).toHaveLength(1)
  })

  test("the same key with a different payload gets the earlier send's children back and creates nothing", async () => {
    const sent = form()
    const first = await submitAdmissionForm(secretClient(), sent)
    if (!first.ok) throw new Error("setup failed")

    const changed = { ...sent, children: [child()] }
    expect(await submitAdmissionForm(secretClient(), changed)).toEqual({
      ok: false,
      error: { kind: "already-sent", children: first.data, complete: true },
    })
    expect(await leadsNamed(changed.children[0].fullName)).toHaveLength(0)
    expect(await leadsNamed(sent.children[0].fullName)).toHaveLength(1)
  })

  test("the same child twice, past the form's own check, is refused on the second card", async () => {
    const twin = child()
    const sent = form({ children: [twin, { ...twin, fullName: twin.fullName.toUpperCase() }] })

    expect(await submitAdmissionForm(secretClient(), sent)).toEqual({
      ok: false,
      error: { kind: "invalid", field: "duplicate_child", child: 1 },
    })
    expect(await leadsNamed(twin.fullName)).toHaveLength(1)
  })

  test("a child already on file gets the same confirmation with its existing number, and no second lead", async () => {
    const sent = form()
    const first = await submitAdmissionForm(secretClient(), sent)
    expect(first.ok).toBe(true)

    const again = { ...sent, submissionKey: randomUUID() }
    expect(await submitAdmissionForm(secretClient(), again)).toEqual(first)
    expect(await leadsNamed(sent.children[0].fullName)).toHaveLength(1)
  })
})

// The secret-key client, except that the first call for the child at
// `failAt` fails as a dropped connection would, before reaching the database.
function failingOnce(failAt: number): SupabaseClient {
  const client = secretClient()
  let failed = false
  return new Proxy(client, {
    get(target, property, receiver) {
      if (property !== "rpc") return Reflect.get(target, property, receiver)
      return (fn: string, args: { child_index?: number }) => {
        if (!failed && args.child_index === failAt) {
          failed = true
          return Promise.resolve({ data: null, error: { message: "fetch failed", details: null, hint: null, code: "" } })
        }
        return target.rpc(fn, args)
      }
    },
  })
}

async function leadOf(name: string) {
  const [item] = await leadsNamed(name)
  const lead = await getLead(await signedIn(ADMISSIONS), item.id)
  if (!lead.ok) throw new Error(`could not read the lead for ${name}`)
  return lead.data
}

describe("several children on one form", () => {
  test("a failure after the first child, then a retry with the same key, creates only the rest and returns every number", async () => {
    const sent = form({ children: [child(), child(), child()] })

    expect(await submitAdmissionForm(failingOnce(1), sent)).toEqual({ ok: false, error: { kind: "unavailable" } })
    expect(await leadsNamed(sent.children[0].fullName)).toHaveLength(1)
    expect(await leadsNamed(sent.children[1].fullName)).toHaveLength(0)
    expect(await leadsNamed(sent.children[2].fullName)).toHaveLength(0)
    const firstNumber = (await leadOf(sent.children[0].fullName)).admissionNumber

    const retry = await submitAdmissionForm(secretClient(), sent)
    if (!retry.ok) throw new Error(`expected a confirmation, got ${JSON.stringify(retry.error)}`)
    expect(retry.data.map((c) => c.fullName)).toEqual(sent.children.map((c) => c.fullName))
    expect(retry.data[0].admissionNumber).toBe(firstNumber)
    expect(new Set(retry.data.map((c) => c.admissionNumber)).size).toBe(3)

    for (const pupil of sent.children) expect(await leadsNamed(pupil.fullName)).toHaveLength(1)
    const leads = await Promise.all(sent.children.map((c) => leadOf(c.fullName)))
    expect(leads.map((l) => l.admissionNumber)).toEqual(retry.data.map((c) => c.admissionNumber))
    // The resumed children joined the contact the first one made, not a new one.
    expect(new Set(leads.map((l) => l.contact!.id)).size).toBe(1)
    // And none of them became a re-application of itself.
    expect(leads.map((l) => l.returningFamily)).toEqual([false, false, false])
  })
})
