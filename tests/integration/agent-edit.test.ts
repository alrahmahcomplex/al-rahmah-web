import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionYears } from "@/lib/admission-form"
import { confirmationOf } from "@/lib/agent-import"
import { agentCodePrefix, followingCode } from "@/lib/agent-registration"
import { toCsv } from "@/lib/import"
import { tanzaniaToday } from "@/lib/school-calendar"
import { editAgent, type AgentEditDraft } from "@/lib/services/agent-edit"
import { checkAgentImportFile, confirmAgentImport } from "@/lib/services/agent-import"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { createLead } from "@/lib/services/leads"
import { changeAgentStatus, createAgent, recreateAgent } from "@/lib/services/marketing-agents"
import { createPromoCode } from "@/lib/services/promo-codes"
import { setLeadReferralCode } from "@/lib/services/referral"

import { anonClient, asSystem, inRolledBackTransaction, secretClient, signedIn, unusedAdmissionNumber } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Edit agent (#668, spec #666 decisions 1–8) against local Supabase: one
// function corrects the name, mobile, WhatsApp, email and code in place.
// Every agent, lead and Promo code is the test's own, with invented names,
// numbers and codes. The login's mobile move, which needs the one test
// number local Auth takes a code for, is in serial/agent-edit-login-phone.

const thisYear = Number(tanzaniaToday().slice(0, 4))
const yesterday = tanzaniaToday(new Date(Date.now() - 24 * 60 * 60 * 1000))

const letter = () => String.fromCharCode(65 + randomInt(0, 26))
const digits = () => String(randomInt(100, 1000))

function mobile() {
  return `07${String(randomInt(10_000_000, 100_000_000))}`
}
const asE164 = (local: string) => `+255${local.slice(1)}`

// Three words whose first letters are random, so a code made from them is
// unlikely to have been held by any record before.
function personName() {
  return `${letter()}ALUM ${letter()}AMISI ${letter()}MARY ${randomUUID().slice(0, 6).toUpperCase()}`
}

type Agent = { id: string; fullName: string; phone: string; code: string; email: string | null }

async function agent({ email = false }: { email?: boolean } = {}): Promise<Agent> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const fullName = personName()
    const phone = mobile()
    const address = email ? `edit-${randomUUID().slice(0, 8)}@example.test` : ""
    const made = await createAgent(await signedIn(MANAGER), {
      fullName,
      phone,
      whatsapp: "",
      email: address,
      code: `${agentCodePrefix(fullName)}-${digits()}`,
    })
    if (made.ok && made.data.kind === "created") {
      return { id: made.data.agent.id, fullName: made.data.agent.fullName, phone: asE164(phone), code: made.data.agent.code, email: address || null }
    }
  }
  throw new Error("could not make an agent")
}

// The sheet's boxes as the agent has them now, with `change` on top.
function boxes(of: Agent, change: Partial<AgentEditDraft> = {}): AgentEditDraft {
  return { fullName: of.fullName, phone: of.phone, whatsapp: "", email: of.email ?? "", code: of.code, ...change }
}

async function edit(of: Agent, change: Partial<AgentEditDraft>, staff = MANAGER) {
  return editAgent(await signedIn(staff), of.id, boxes(of, change))
}

async function row(id: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query("select full_name, phone, whatsapp, email, code, user_id from public.marketing_agents where id = $1", [id])).rows[0],
  )
}

async function codedLead(code: string) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Edit Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 5", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const set = await setLeadReferralCode(await signedIn(ADMISSIONS), created.data.leadId, code)
  if (!set.ok) throw new Error(`could not set the code: ${set.error}`)
  return created.data.leadId
}

describe("who may edit", () => {
  test("only staff with agents.approve: Admissions Staff, the Accountant and a signed-out visitor are refused, and nothing changes", async () => {
    const one = await agent()
    expect(await edit(one, { fullName: "CHANGED BY ADMISSIONS" }, ADMISSIONS)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await edit(one, { fullName: "CHANGED BY ACCOUNTANT" }, ACCOUNTANT)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await editAgent(anonClient(), one.id, boxes(one, { fullName: "CHANGED BY NOBODY" }))).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect((await row(one.id)).full_name).toBe(one.fullName)
  })

  test("an unknown agent, a retired one and a save with nothing changed are refused", async () => {
    const one = await agent()
    expect(await editAgent(await signedIn(MANAGER), randomUUID(), boxes(one))).toEqual({ ok: false, error: { kind: "not-found" } })
    expect(await edit(one, {})).toEqual({ ok: false, error: { kind: "no-change" } })
    // The same values typed another way are no change either.
    expect(await edit(one, { fullName: ` ${one.fullName.replace(" ", "   ")} `, phone: `0${one.phone.slice(4)}` })).toEqual({
      ok: false,
      error: { kind: "no-change" },
    })
    const retired = await changeAgentStatus(await signedIn(MANAGER), one.id, "retire", "Test: wrong record")
    expect(retired.ok).toBe(true)
    expect(await edit(one, { fullName: "AFTER RETIRE" })).toEqual({ ok: false, error: { kind: "retired" } })
  })
})

describe("saving", () => {
  test("name, mobile, WhatsApp and email change in one save, each its own history entry with the old and the new value", async () => {
    const one = await agent({ email: true })
    const newPhone = mobile()
    const newWhatsApp = mobile()
    const newEmail = `edited-${randomUUID().slice(0, 8)}@example.test`
    const saved = await edit(one, { fullName: `${one.fullName} JR`, phone: newPhone, whatsapp: newWhatsApp, email: newEmail.toUpperCase() })
    expect(saved).toEqual({
      ok: true,
      data: {
        agent: { id: one.id, fullName: `${one.fullName} JR`, phone: asE164(newPhone), whatsapp: asE164(newWhatsApp), email: newEmail, code: one.code },
        changed: ["full_name", "phone", "whatsapp", "email"],
        previousCode: null,
        loginMoved: false,
      },
    })

    const entries = await asSystem(async (sql) => {
      const found = await sql.query<{ old_values: Record<string, unknown>; new_values: Record<string, unknown>; actor_staff_id: string }>(
        "select old_values, new_values, actor_staff_id from public.audit_log where table_name = 'marketing_agents' and row_id = $1 and action = 'update' order by id",
        [one.id],
      )
      return found.rows
    })
    const fields = entries.map((entry) => Object.keys(entry.new_values).filter((key) => key !== "search_text"))
    expect(fields).toEqual([["full_name"], ["phone"], ["whatsapp"], ["email"]])
    expect(fields.map(([field], i) => entries[i].old_values[field])).toEqual([one.fullName, one.phone, null, one.email])
    expect(entries[1].new_values.phone).toBe(asE164(newPhone))
    expect(new Set(entries.map((entry) => entry.actor_staff_id))).toEqual(new Set([MANAGER.id]))
  })

  test("an email can be cleared before the agent joins", async () => {
    const one = await agent({ email: true })
    const saved = await edit(one, { email: "" })
    expect(saved.ok && saved.data.changed).toEqual(["email"])
    expect((await row(one.id)).email).toBeNull()
  })
})

describe("the code", () => {
  test("follows a corrected name: new initials, the same number; the old code is never given again", async () => {
    const one = await agent()
    const words = one.fullName.split(" ")
    const swapped = words[1].startsWith("K") ? "Q" : "K"
    const corrected = [words[0], `${swapped}${words[1].slice(1)}`, ...words.slice(2)].join(" ")
    const next = followingCode(one.code, corrected)
    expect(next.slice(4)).toBe(one.code.slice(4))
    expect(next).not.toBe(one.code)

    const saved = await edit(one, { fullName: corrected, code: next })
    expect(saved.ok && saved.data).toMatchObject({ changed: ["full_name", "code"], previousCode: one.code, agent: { code: next } })

    const state = await asSystem(async (sql) => {
      const found = await sql.query<{ holder: string | null; old_holder: string | null; retired: boolean }>(
        `select (select a.id::text from public.agent_for_code($1) a) as holder,
                (select a.id::text from public.agent_for_code($2) a) as old_holder,
                public.discount_code_retired($2) as retired`,
        [next, one.code],
      )
      return found.rows[0]
    })
    expect(state).toEqual({ holder: one.id, old_holder: null, retired: true })

    // Going back to the old code, or giving it to another agent, is refused.
    const back = await editAgent(await signedIn(MANAGER), one.id, { ...boxes(one), fullName: corrected, code: one.code })
    expect(back).toEqual({ ok: false, error: { kind: "retired-code" } })
    const other = await agent()
    expect(await edit(other, { code: one.code })).toEqual({ ok: false, error: { kind: "retired-code" } })
  })

  test("the database's initials rule and the sheet's agree", async () => {
    const names = ["SALUM HAMISI OMARY", "SALUM KHAMIS OMARY", "JOHN DOE", "MADONNA", "ÉMILE ALI JUMA", "JO", "AMINA HASSAN BIN SALIM", "O'NEIL MWITA"]
    const fromDatabase = await asSystem(async (sql) => {
      const found = await sql.query<{ prefix: string }>("select public.marketing_agent_code_prefix(n) as prefix from unnest($1::text[]) with ordinality as t (n, i) order by i", [names])
      return found.rows.map((r) => r.prefix)
    })
    expect(fromDatabase).toEqual(names.map(agentCodePrefix))
  })

  test("stays while an applicant carries it, saying how many; the name still changes", async () => {
    const one = await agent()
    await codedLead(one.code)
    await codedLead(one.code)
    expect(await edit(one, { code: followingCode(one.code, "ZUBERI YUSUF XAVIER") })).toEqual({
      ok: false,
      error: { kind: "code-carried", students: 2 },
    })
    const saved = await edit(one, { fullName: `${one.fullName} II` })
    expect(saved.ok && saved.data.changed).toEqual(["full_name"])
    expect((await row(one.id)).code).toBe(one.code)
  })

  test("refuses a code of another shape, one another agent holds and one a Promo code holds", async () => {
    const one = await agent()
    expect(await edit(one, { code: "AB-12" })).toEqual({ ok: false, error: { kind: "invalid", field: "code" } })
    expect(await edit(one, { code: "ABCD-123" })).toEqual({ ok: false, error: { kind: "invalid", field: "code" } })

    const other = await agent()
    expect(await edit(one, { code: other.code })).toEqual({ ok: false, error: { kind: "code-taken", code: other.code, holder: other.fullName } })

    let promo: { code: string; name: string } | null = null
    for (let attempt = 0; attempt < 5 && !promo; attempt++) {
      const code = `Q${letter()}${letter()}-${digits()}`
      const name = `Edit promo ${randomUUID().slice(0, 6)}`
      const made = await createPromoCode(await signedIn(SUPER_ADMIN), { name, code, amount: 5000, endsOn: null, note: null })
      if (made.ok) promo = { code: made.data.code, name }
    }
    if (!promo) throw new Error("could not make a Promo code")
    expect(await edit(one, { code: promo.code })).toEqual({ ok: false, error: { kind: "code-taken", code: promo.code, holder: promo.name } })
    expect((await row(one.id)).code).toBe(one.code)
  })

  test("stays while a re-application not yet reviewed carries it", async () => {
    const one = await agent()
    // A child already on file, sent again on the Admission form with the code.
    const [, nextYear] = admissionYears()
    const parent = { fullName: "Mama Hariri", relationship: "Mother" as const, phone: `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}` }
    const studentName = `Mtoto Hariri ${randomUUID().slice(0, 8)}`
    const admissionNumber = await unusedAdmissionNumber()
    await asSystem(async (sql) => {
      const contact = await sql.query<{ id: string }>(
        "insert into public.guardian_contacts (full_name, phone, origin) values ($1, $2, 'admission_form') returning id",
        [parent.fullName, asE164(parent.phone)],
      )
      await sql.query(
        `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding,
           status, visit_date, guardian_contact_id, custodian_relationship)
         values ($1, $2, 'STD 3', $3, 'Day', 'Visited', '2026-09-01', $4, 'Mother')`,
        [admissionNumber, studentName, nextYear, contact.rows[0].id],
      )
    })
    const sent = await submitAdmissionForm(secretClient(), {
      submissionKey: randomUUID(),
      parent,
      children: [{ fullName: studentName, className: "STD 3", enrollmentYear: nextYear, dayOrBoarding: "Day" }],
      discountCode: one.code,
      noticeVersion: "form_v2",
    })
    expect(sent.ok).toBe(true)
    // Only the re-application carries the code: no lead holds it.
    const carriers = await inRolledBackTransaction(async (sql) => ({
      reApplications: (
        await sql.query(
          `select 1 from public.re_applications r join public.leads l on l.id = r.lead_id
           where l.student_name = $1 and r.reviewed_at is null and r.discount_code = $2`,
          [studentName, one.code],
        )
      ).rowCount,
      leads: (await sql.query("select 1 from public.leads where referral_code = $1", [one.code])).rowCount,
    }))
    expect(carriers).toEqual({ reApplications: 1, leads: 0 })

    expect(await edit(one, { code: followingCode(one.code, "ZUBERI YUSUF XAVIER") })).toEqual({
      ok: false,
      error: { kind: "code-carried", students: 1 },
    })
  })

  test("stays while an earlier, Recreated record of the agent holds it; the name still changes", async () => {
    const first = await agent()
    const remade = await recreateAgent(
      await signedIn(MANAGER),
      first.id,
      { fullName: first.fullName, phone: first.phone, whatsapp: "", email: "" },
      "Test: corrected record",
    )
    if (!remade.ok) throw new Error(`could not recreate: ${JSON.stringify(remade.error)}`)
    const one: Agent = { ...first, id: remade.data.agent.id }
    expect(await edit(one, { code: followingCode(one.code, "ZUBERI YUSUF XAVIER") })).toEqual({ ok: false, error: { kind: "code-recreated" } })
    const saved = await edit(one, { fullName: `${one.fullName} II` })
    expect(saved.ok && saved.data.changed).toEqual(["full_name"])
    expect((await row(one.id)).code).toBe(first.code)
  })

  test("refuses a code a retired record held", async () => {
    const gone = await agent()
    expect((await changeAgentStatus(await signedIn(MANAGER), gone.id, "retire", "Test: wrong record")).ok).toBe(true)
    const one = await agent()
    expect(await edit(one, { code: gone.code })).toEqual({ ok: false, error: { kind: "retired-code" } })
  })
})

describe("the mobile", () => {
  test("must be free among current agents, and must be a mobile", async () => {
    const one = await agent()
    const other = await agent()
    expect(await edit(one, { phone: `0${other.phone.slice(4)}` })).toEqual({
      ok: false,
      error: { kind: "phone-taken", phone: `0${other.phone.slice(4)}`, holder: { fullName: other.fullName, code: other.code } },
    })
    expect(await edit(one, { phone: "" })).toEqual({ ok: false, error: { kind: "invalid", field: "phone" } })
    expect(await edit(one, { phone: "12345" })).toEqual({ ok: false, error: { kind: "invalid", field: "phone" } })
    expect((await row(one.id)).phone).toBe(one.phone)
  })

  test("an imported agent with no mobile may stay without one, but a typed number must be a mobile", async () => {
    // An import may leave the mobile empty.
    let one: Agent | null = null
    for (let attempt = 0; attempt < 5 && !one; attempt++) {
      const fullName = personName()
      const code = `${agentCodePrefix(fullName)}-${digits()}`
      const file = new TextEncoder().encode(toCsv([["Code", "Full name", "Mobile", "WhatsApp", "Email"], [code, fullName, "", "", ""]]))
      const checked = await checkAgentImportFile(await signedIn(MANAGER), `edit-${randomUUID().slice(0, 8)}.csv`, file)
      if (!checked.ok || checked.data.rows[0]?.verdict?.verdict !== "create") continue
      const done = await confirmAgentImport(await signedIn(MANAGER), confirmationOf(checked.data))
      if (!done.ok) continue
      const id = await inRolledBackTransaction(
        async (sql) => (await sql.query<{ id: string }>("select id from public.marketing_agents where code = $1 and retired_at is null", [code])).rows[0]?.id,
      )
      if (id) one = { id, fullName, phone: "", code, email: null }
    }
    if (!one) throw new Error("could not import an agent")
    expect(await edit(one, { fullName: `${one.fullName} II`, phone: "12345" })).toEqual({ ok: false, error: { kind: "invalid", field: "phone" } })
    expect(await row(one.id)).toMatchObject({ full_name: one.fullName, phone: null })

    const saved = await edit(one, { fullName: `${one.fullName} II` })
    expect(saved.ok && saved.data.changed).toEqual(["full_name"])
    const filled = mobile()
    const withMobile = await edit({ ...one, fullName: `${one.fullName} II` }, { phone: filled })
    expect(withMobile.ok && withMobile.data.agent.phone).toBe(asE164(filled))
  })

  test("a retired agent's mobile is free again", async () => {
    const gone = await agent()
    expect((await changeAgentStatus(await signedIn(MANAGER), gone.id, "retire", "Test: wrong record")).ok).toBe(true)
    const one = await agent()
    const saved = await edit(one, { phone: `0${gone.phone.slice(4)}` })
    expect(saved.ok && saved.data.agent.phone).toBe(gone.phone)
  })
})

describe("the email", () => {
  async function joined() {
    const one = await agent({ email: true })
    const login = await secretClient().auth.admin.createUser({ email: one.email!, password: "fixture-password", email_confirm: true })
    if (login.error || !login.data.user) throw new Error(`could not create the login: ${login.error?.message}`)
    return one
  }

  test("a joined agent's email is theirs: a new one is refused, the one on file passes, and the rest still saves", async () => {
    const one = await joined()
    expect(await edit(one, { email: `other-${randomUUID().slice(0, 8)}@example.test` })).toEqual({ ok: false, error: { kind: "email-locked" } })
    expect(await edit(one, { email: "" })).toEqual({ ok: false, error: { kind: "email-locked" } })
    const saved = await edit(one, { fullName: `${one.fullName} B` })
    expect(saved.ok && saved.data.changed).toEqual(["full_name"])
    expect((await row(one.id)).email).toBe(one.email)
  })

  test("refuses an email another agent or a staff member uses", async () => {
    const one = await agent({ email: true })
    const other = await agent({ email: true })
    const taken = await edit(one, { email: other.email! })
    expect(taken.ok === false && taken.error.kind).toBe("email-taken")
    const staff = await edit(one, { email: MANAGER.email })
    expect(staff).toEqual({ ok: false, error: { kind: "email-taken", email: MANAGER.email, agent: null } })
    expect((await row(one.id)).email).toBe(one.email)
  })

  test("refuses an email of the wrong shape", async () => {
    const one = await agent()
    expect(await edit(one, { email: "no-at-sign" })).toEqual({ ok: false, error: { kind: "invalid", field: "email" } })
  })
})

describe("the database guard", () => {
  test("still refuses a code or mobile change made any other way", async () => {
    const one = await agent()
    await expect(
      asSystem((sql) => sql.query("update public.marketing_agents set code = $1 where id = $2", [followingCode(one.code, "ZUBERI YUSUF XAVIER"), one.id])),
    ).rejects.toThrow("agent_locked")
    await expect(asSystem((sql) => sql.query("update public.marketing_agents set phone = $1 where id = $2", [asE164(mobile()), one.id]))).rejects.toThrow(
      "agent_locked",
    )
    // The setting opens the guard for the one agent it names, and no other.
    const other = await agent()
    await expect(
      asSystem(async (sql) => {
        await sql.query("select set_config('app.agent_edit', $1, true)", [other.id])
        await sql.query("update public.marketing_agents set code = $1 where id = $2", [followingCode(one.code, "ZUBERI YUSUF XAVIER"), one.id])
      }),
    ).rejects.toThrow("agent_locked")
  })
})
