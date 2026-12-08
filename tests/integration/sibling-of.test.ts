import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, onTestFinished, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { declineLead } from "@/lib/services/lead-closure"
import { getLeadFee } from "@/lib/services/lead-fees"
import { createLead, getLead, type LeadClass, type NewContact } from "@/lib/services/leads"
import { recordPayment, type PaymentInput } from "@/lib/services/school-fee-payments"
import { linkSibling, type LinkSiblingInput } from "@/lib/services/sibling-groups"

import { anonClient, asSystem, inRolledBackTransaction, signedIn } from "../support/db"
import { claimFeeYear } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// "Sibling of" linking and the new Sibling fee rule (#301), through the
// services and the database functions against local Supabase. Each test makes
// its own families in a year it claims. The fathers' names come from the
// students' names: "Amina Juma Hassan" has the father "Juma Hassan".

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

// Day fees: KG 1 1,100,000; STD 2 2,000,000; STD 6 2,100,000; FORM 1 2,800,000.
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
const STD2 = 2_000_000
const FORM1 = 2_800_000
const SIBLING = { kind: "sibling", percent: 10 }
const tenOff = (fee: number) => fee - fee / 10

async function yearWithSchedule(): Promise<number> {
  const claim = await claimFeeYear()
  onTestFinished(claim.release)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`)
  return claim.year
}

function parent(): NewContact {
  // A leading 05 keeps it clear of the seeded numbers and the other sibling suites.
  return {
    fullName: `Sibling Of Parent ${randomUUID().slice(0, 6)}`,
    relationship: "Mother",
    phone: `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}`,
  }
}

// A father's name of two words no other test uses.
function father(): string {
  const word = () => randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "a")
  return `F${word()} H${word()}`
}

async function contactOf(leadId: string): Promise<string> {
  const lead = await getLead(await signedIn(ADMISSIONS), leadId)
  if (!lead.ok) throw new Error(`no lead: ${lead.error}`)
  return lead.data.contact!.id
}

async function pass(leadId: string, year: number) {
  const admissions = await signedIn(ADMISSIONS)
  const registered = await registerForInterview(admissions, leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const recorded = await recordInterviewResult(admissions, registered.data.interviewId, {
    interviewDate: today,
    result: "Passed",
    score: 80,
  })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [leadId, year]))
}

// A Passed child in `year`, on a new contact or on `contactId`.
async function child(year: number, fatherName: string, className: LeadClass, contactId?: string): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: contactId ? { contactId } : { contact: parent() },
    student: { fullName: `Kid${randomUUID().slice(0, 6)} ${fatherName}`, className, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  await pass(created.data.leadId, year)
  return created.data.leadId
}

async function link(input: LinkSiblingInput) {
  const linked = await linkSibling(await signedIn(ADMISSIONS), input)
  if (!linked.ok) throw new Error(`link failed: ${JSON.stringify(linked.error)}`)
  return linked.data
}

async function pay(leadId: string, amount: number, type: PaymentInput["type"] = "full_payment") {
  const paid = await recordPayment(await signedIn(ACCOUNTANT), leadId, { type, amount, paidOn: today }, randomUUID())
  if (!paid.ok) throw new Error(`payment failed: ${paid.error}`)
}

async function payInFull(leadId: string) {
  await pay(leadId, (await feeOf(leadId)).schoolFee)
}

async function statusOf(leadId: string) {
  const lead = await getLead(await signedIn(ADMISSIONS), leadId)
  if (!lead.ok) throw new Error(`no lead: ${lead.error}`)
  return lead.data.status
}

async function feeOf(leadId: string) {
  const fee = await getLeadFee(await signedIn(ADMISSIONS), leadId)
  if (!fee.ok || fee.data.kind !== "fee") throw new Error(`no fee: ${JSON.stringify(fee)}`)
  return fee.data
}

type Stored = { result: string; source: string; locked_result: string | null; cause: string | null }

async function resultOf(leadId: string, sql?: Client): Promise<Stored> {
  const read = async (client: Client) =>
    (
      await client.query<Stored>(
        `select coalesce(r.result::text, 'none') as result, coalesce(r.source::text, 'auto') as source,
                r.locked_result::text as locked_result, r.cause
         from (select 1) one left join public.lead_sibling_results r on r.lead_id = $1`,
        [leadId],
      )
    ).rows[0]
  return sql ? read(sql) : inRolledBackTransaction(read)
}

type Membership = { group_id: string | null; legacy: boolean; basis: string | null; sibling_of_lead_id: string | null } | null

async function membershipOf(leadId: string): Promise<Membership> {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<NonNullable<Membership>>(
          "select group_id, legacy, basis, sibling_of_lead_id from public.sibling_group_members where lead_id = $1",
          [leadId],
        )
      ).rows[0] ?? null,
  )
}

async function fullPayerOf(groupId: string): Promise<string | null> {
  return inRolledBackTransaction(
    async (sql) => (await sql.query("select full_payer_lead_id from public.sibling_groups where id = $1", [groupId])).rows[0].full_payer_lead_id,
  )
}

async function fatherOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query("select father_full_name as name, father_full_name_source as source from public.leads where id = $1", [leadId]))
        .rows[0] as { name: string | null; source: string | null },
  )
}

// Links `later` to `first` on another contact, with the same father: two
// children registered together. Returns the group.
async function together(first: string, later: string): Promise<string> {
  const linked = await link({ leadId: later, siblingOfLeadId: first })
  if (linked.kind !== "linked") throw new Error(`not linked: ${JSON.stringify(linked)}`)
  expect(linked.basis).toBe("matched")
  return linked.groupId
}

describe("the owner's two examples", () => {
  test("January and April: the child Enrolled at full alone keeps its fee, and the dearer sibling linked later gets 10%", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const january = await child(year, name, "KG 1")
    await payInFull(january)
    expect(await statusOf(january)).toBe("Enrolled")
    expect(await resultOf(january)).toMatchObject({ result: "full", locked_result: "full" })

    const april = await child(year, name, "FORM 1")
    expect(await feeOf(april)).toMatchObject({ schoolFee: FORM1, discount: null })
    await together(january, april)

    expect(await feeOf(april)).toMatchObject({ schoolFee: tenOff(FORM1), discount: SIBLING })
    expect(await resultOf(april)).toMatchObject({ result: "ten", source: "auto" })
    expect(await feeOf(january)).toMatchObject({ schoolFee: KG1, discount: null })
    expect(await resultOf(january)).toMatchObject({ result: "full", locked_result: "full" })
  })
})

describe("the full payer", () => {
  test("a Declined full payer: a new one is chosen among the members not yet Enrolled, and Enrolled fees stay", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const dear = await child(year, name, "FORM 1")
    const middle = await child(year, name, "STD 2")
    const cheap = await child(year, name, "KG 1")
    const group = await together(dear, middle)
    await link({ leadId: cheap, siblingOfLeadId: dear })
    expect(await fullPayerOf(group)).toBe(dear)

    await payInFull(cheap)
    expect(await resultOf(cheap)).toMatchObject({ result: "ten", locked_result: "ten" })

    const declined = await declineLead(await signedIn(MANAGER), dear, { reason: "Other", explanation: "For the test." })
    expect(declined.ok).toBe(true)

    expect(await fullPayerOf(group)).toBe(middle)
    expect(await feeOf(middle)).toMatchObject({ schoolFee: STD2, discount: null })
    expect(await feeOf(cheap)).toMatchObject({ schoolFee: tenOff(KG1), discount: SIBLING })
    expect(await resultOf(cheap)).toMatchObject({ result: "ten", locked_result: "ten" })
  })

  test("two links into one group at once are taken in turn: one full payer, never two", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const first = await child(year, name, "KG 1")
    const second = await child(year, name, "STD 2")
    const third = await child(year, name, "FORM 1")
    const [a, b] = await Promise.all([
      link({ leadId: second, siblingOfLeadId: first }),
      link({ leadId: third, siblingOfLeadId: first }),
    ])
    expect(a).toMatchObject({ kind: "linked", basis: "matched" })
    expect(b).toMatchObject({ kind: "linked", basis: "matched" })
    const group = (a as { groupId: string }).groupId
    expect((b as { groupId: string }).groupId).toBe(group)

    const payer = await fullPayerOf(group)
    const results = await Promise.all([first, second, third].map((id) => resultOf(id)))
    expect(results.filter((r) => r.result === "full")).toHaveLength(1)
    expect(results.filter((r) => r.result === "ten")).toHaveLength(2)
    expect(payer).not.toBe(first)
  })
})

describe("the father's-name check", () => {
  test("editing a name from different to the same does not link without a granted request, on either edit path", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const first = await child(year, name, "STD 2")
    const other = await child(year, father(), "KG 1")
    await link({ leadId: other, siblingOfLeadId: first })
    expect(await membershipOf(other)).toMatchObject({ basis: "request_needed" })

    const admissions = await signedIn(ADMISSIONS)
    const edited = await admissions.rpc("update_lead_details", { lead_id: other, changes: { father_full_name: name } })
    expect(edited.error).toBeNull()
    expect(await fatherOf(other)).toEqual({ name, source: "edited" })
    expect(await membershipOf(other)).toMatchObject({ basis: "request_needed" })
    expect(await feeOf(other)).toMatchObject({ schoolFee: KG1, discount: null })

    // A third child whose student-name correction re-derives the father's name.
    const third = await child(year, father(), "KG 1")
    await link({ leadId: third, siblingOfLeadId: first })
    const renamed = await admissions.rpc("update_lead_details", { lead_id: third, changes: { full_name: `Renamed ${name}` } })
    expect(renamed.error).toBeNull()
    expect(await fatherOf(third)).toEqual({ name, source: "derived" })
    expect(await membershipOf(third)).toMatchObject({ basis: "request_needed" })
    expect(await feeOf(third)).toMatchObject({ discount: null })
  })
})

describe("groups", () => {
  test("a group across two contacts takes both Family locks before anything else", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const first = await child(year, name, "STD 2")
    const second = await child(year, name, "KG 1")
    await together(first, second)
    const otherContact = await contactOf(first)

    await inRolledBackTransaction(async (holder) => {
      await holder.query("select pg_advisory_xact_lock(hashtext('lead_family'), hashtext($1))", [otherContact])
      const paying = payInFull(second)
      for (let tries = 0; ; tries++) {
        const { rows } = await holder.query<{ n: number }>(
          `select count(*)::int as n from pg_locks
           where locktype = 'advisory' and not granted and classid::int = hashtext('lead_family') and objid::int = hashtext($1)`,
          [otherContact],
        )
        if (rows[0].n > 0) break
        if (tries > 100) throw new Error("the payment never waited")
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      // It holds no row of the lead while it waits.
      const free = await inRolledBackTransaction(async (other) => {
        await other.query("set local lock_timeout = '200ms'")
        return (await other.query("select id from public.leads where id = $1 for update", [second])).rowCount
      })
      expect(free).toBe(1)
      await holder.query("rollback")
      await holder.query("begin")
      await paying
    })
    expect(await statusOf(second)).toBe("Enrolled")
  })

  // The kill switch test lives in serial/sibling-kill-switch.test.ts: the
  // switch is global, and tests running beside it deadlocked (#384).
})

describe("who may link", () => {
  test("needs leads.edit, an open lead and two different leads", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const first = await child(year, name, "STD 2")
    const second = await child(year, name, "KG 1")

    expect(await linkSibling(anonClient(), { leadId: second, siblingOfLeadId: first })).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await linkSibling(await signedIn(ACCOUNTANT), { leadId: second, siblingOfLeadId: first })).toEqual({
      ok: false,
      error: { kind: "forbidden" },
    })
    expect(await linkSibling(await signedIn(ADMISSIONS), { leadId: first, siblingOfLeadId: first })).toEqual({
      ok: false,
      error: { kind: "invalid", field: "sibling_of" },
    })
    expect(await linkSibling(await signedIn(ADMISSIONS), { leadId: randomUUID(), siblingOfLeadId: first })).toEqual({
      ok: false,
      error: { kind: "not-found" },
    })

    expect((await declineLead(await signedIn(MANAGER), first, { reason: "Other", explanation: "For the test." })).ok).toBe(true)
    expect(await linkSibling(await signedIn(ADMISSIONS), { leadId: second, siblingOfLeadId: first })).toEqual({
      ok: false,
      error: { kind: "lead-closed" },
    })
    expect(await membershipOf(second)).toBeNull()
  })
})

