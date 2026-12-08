import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, onTestFinished, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { getLeadFee } from "@/lib/services/lead-fees"
import { createLead, getLead, type LeadClass, type NewContact } from "@/lib/services/leads"
import { recordPayment } from "@/lib/services/school-fee-payments"
import { linkSibling, type LinkSiblingInput } from "@/lib/services/sibling-groups"
import {
  decideSiblingRequest,
  dismissSiblingFeeEdit,
  getLeadSiblingRequests,
  listPendingSiblingRequests,
  requestSiblingDiscount,
} from "@/lib/services/sibling-requests"

import { anonClient, asSystem, inRolledBackTransaction, signedIn } from "../support/db"
import { claimFeeYear } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Sibling discount requests (#302), through the services and the database
// functions against local Supabase. Each test makes its own families in a
// year it claims. The fathers' names come from the students' names: "Kid
// Juma Hassan" has the father "Juma Hassan".

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

// Day fees: KG 1 1,100,000; STD 2 2,000,000; FORM 1 2,800,000.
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
const PROOF = "Birth certificates show the same mother."

async function yearWithSchedule(): Promise<number> {
  const claim = await claimFeeYear()
  onTestFinished(claim.release)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`)
  return claim.year
}

function parent(): NewContact {
  return {
    fullName: `Sibling Request Parent ${randomUUID().slice(0, 6)}`,
    relationship: "Mother",
    phone: `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}`,
  }
}

// A father's name of two words no other test uses.
function father(): string {
  const word = () => randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "a")
  return `R${word()} Q${word()}`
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

// A Passed child in `year`, on a new contact.
async function child(year: number, fatherName: string, className: LeadClass): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: parent() },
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

async function feeOf(leadId: string) {
  const fee = await getLeadFee(await signedIn(ADMISSIONS), leadId)
  if (!fee.ok || fee.data.kind !== "fee") throw new Error(`no fee: ${JSON.stringify(fee)}`)
  return fee.data
}

async function payInFull(leadId: string) {
  const paid = await recordPayment(
    await signedIn(ACCOUNTANT),
    leadId,
    { type: "full_payment", amount: (await feeOf(leadId)).schoolFee, paidOn: today },
    randomUUID(),
  )
  if (!paid.ok) throw new Error(`payment failed: ${paid.error}`)
}

async function statusOf(leadId: string) {
  const lead = await getLead(await signedIn(ADMISSIONS), leadId)
  if (!lead.ok) throw new Error(`no lead: ${lead.error}`)
  return lead.data.status
}

async function membershipOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{ group_id: string | null; basis: string | null }>(
          "select group_id, basis from public.sibling_group_members where lead_id = $1",
          [leadId],
        )
      ).rows[0] ?? null,
  )
}

async function lockedOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query<{ locked: string | null }>("select locked_result::text as locked from public.lead_sibling_results where lead_id = $1", [leadId]))
        .rows[0]?.locked ?? null,
  )
}

// Two children of one father, linked: a group of two. Returns the group.
async function pair(year: number, name: string, first: LeadClass = "STD 2", second: LeadClass = "STD 2") {
  const a = await child(year, name, first)
  const b = await child(year, name, second)
  const linked = await link({ leadId: b, siblingOfLeadId: a })
  if (linked.kind !== "linked") throw new Error(`not linked: ${JSON.stringify(linked)}`)
  return { a, b, group: linked.groupId }
}

// A child of another father linked to `to`: it waits on a request.
async function waitingChild(year: number, to: string, className: LeadClass = "KG 1") {
  const id = await child(year, father(), className)
  expect(await link({ leadId: id, siblingOfLeadId: to })).toMatchObject({ kind: "linked", basis: "request_needed" })
  return id
}

async function ask(leadId: string, siblingOfLeadId?: string) {
  const asked = await requestSiblingDiscount(await signedIn(ADMISSIONS), {
    leadId,
    note: PROOF,
    requestId: randomUUID(),
    siblingOfLeadId,
  })
  if (!asked.ok) throw new Error(`request failed: ${JSON.stringify(asked.error)}`)
  return asked.data
}

async function grant(requestId: string) {
  const decided = await decideSiblingRequest(await signedIn(MANAGER), requestId, { decision: "grant" })
  if (!decided.ok) throw new Error(`grant failed: ${decided.error}`)
}

async function refuse(requestId: string, reason = "The certificates name two mothers.") {
  const decided = await decideSiblingRequest(await signedIn(MANAGER), requestId, { decision: "refuse", reason })
  if (!decided.ok) throw new Error(`refusal failed: ${decided.error}`)
}

async function requestsOf(leadId: string) {
  const read = await getLeadSiblingRequests(await signedIn(ADMISSIONS), leadId)
  if (!read.ok) throw new Error(`read failed: ${read.error}`)
  return read.data
}

describe("granting and refusing", () => {
  test("a grant for an Enrolled student leaves its fee alone, marks a fee edit needed, and anchors its siblings", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const enrolled = await child(year, father(), "STD 2")
    await payInFull(enrolled)
    expect(await statusOf(enrolled)).toBe("Enrolled")
    expect(await lockedOf(enrolled)).toBe("full")

    // Its sibling by another father, and that sibling's brother, not yet Enrolled.
    const { a: other, b: brother } = await pair(year, name, "FORM 1", "KG 1")
    expect(await link({ leadId: enrolled, siblingOfLeadId: other })).toMatchObject({ kind: "linked", basis: "request_needed" })
    expect(await feeOf(other)).toMatchObject({ schoolFee: FORM1, discount: null })

    const requestId = await ask(enrolled)
    await grant(requestId)

    expect(await feeOf(enrolled)).toMatchObject({ schoolFee: STD2, discount: null })
    expect(await lockedOf(enrolled)).toBe("full")
    expect(await requestsOf(enrolled)).toEqual([expect.objectContaining({ state: "granted", feeEdit: "needed" })])
    // Enrolled at full and counting, it is an anchor: both get 10%.
    expect(await feeOf(other)).toMatchObject({ schoolFee: tenOff(FORM1), discount: SIBLING })
    expect(await feeOf(brother)).toMatchObject({ schoolFee: tenOff(KG1), discount: SIBLING })

    // Only payments.record may dismiss it, with a reason.
    expect(await dismissSiblingFeeEdit(await signedIn(ADMISSIONS), enrolled, "Invoice already sent.")).toEqual({
      ok: false,
      error: "forbidden",
    })
    expect(await dismissSiblingFeeEdit(await signedIn(ACCOUNTANT), enrolled, " ")).toEqual({ ok: false, error: "invalid" })
    expect(await dismissSiblingFeeEdit(await signedIn(ACCOUNTANT), enrolled, "Invoice already sent.")).toEqual({ ok: true, data: null })
    expect(await requestsOf(enrolled)).toEqual([
      expect.objectContaining({ feeEdit: "dismissed", feeEditReason: "Invoice already sent.", feeEditClosedBy: "Test Accountant" }),
    ])
    expect(await dismissSiblingFeeEdit(await signedIn(ACCOUNTANT), enrolled, "Again.")).toEqual({ ok: false, error: "not-needed" })
    expect(await feeOf(enrolled)).toMatchObject({ schoolFee: STD2 })
  })
})

describe("a refusal holds", () => {
  test("a name correction that makes the names match keeps a Pending request open, and leaves a refused member refused", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const { a } = await pair(year, name)
    const pendingOne = await waitingChild(year, a)
    const refusedOne = await waitingChild(year, a)
    const admissions = await signedIn(ADMISSIONS)

    const open = await ask(pendingOne)
    await refuse(await ask(refusedOne))

    for (const id of [pendingOne, refusedOne]) {
      expect((await admissions.rpc("update_lead_details", { lead_id: id, changes: { father_full_name: name } })).error).toBeNull()
    }
    expect(await requestsOf(pendingOne)).toEqual([expect.objectContaining({ id: open, state: "pending" })])
    expect(await membershipOf(pendingOne)).toMatchObject({ basis: "request_needed" })
    expect(await membershipOf(refusedOne)).toMatchObject({ basis: "refused" })
    expect(await feeOf(pendingOne)).toMatchObject({ discount: null })
    expect(await feeOf(refusedOne)).toMatchObject({ discount: null })

    // A second request waits and does not count; its grant lifts the refusal.
    const again = await ask(refusedOne)
    expect(await feeOf(refusedOne)).toMatchObject({ discount: null })
    await grant(again)
    expect(await membershipOf(refusedOne)).toMatchObject({ basis: "granted" })
    expect(await feeOf(refusedOne)).toMatchObject({ discount: SIBLING })
  })
})

describe("merges", () => {
  test("a merge locks the Pending requests it moves in id order, so two merges sharing them can't deadlock", async () => {
    const year = await yearWithSchedule()
    const nameA = father()
    const nameC = father()
    const a = await pair(year, nameA)
    const c = await pair(year, nameC)
    // Two requests between the same two groups, one each way.
    const aIntoC = await ask(a.b, c.a)
    const cIntoA = await ask(c.b, a.a)

    // Merging A moves cIntoA first (it asks about A), then aIntoC; merging C
    // the other way round. Merge the side whose first move is the higher id,
    // while the lower id is held elsewhere.
    const [low, high] = [aIntoC, cIntoA].sort()
    const fromA = cIntoA === high
    const from = fromA ? a : c
    const into = await pair(year, fromA ? nameA : nameC)

    await inRolledBackTransaction(async (holder) => {
      await holder.query("select id from public.discount_requests where id = $1 for update", [low])
      const xid = (await holder.query<{ xid: string }>("select pg_current_xact_id()::text as xid")).rows[0].xid
      const merging = link({ leadId: from.b, siblingOfLeadId: into.a })
      for (let tries = 0; ; tries++) {
        const { rows } = await holder.query<{ n: number }>(
          "select count(*)::int as n from pg_locks where locktype = 'transactionid' and transactionid::text = $1 and not granted",
          [xid],
        )
        if (rows[0].n > 0) break
        if (tries > 100) throw new Error("the merge never waited")
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      // It holds the higher request free while it waits for the lower one.
      const free = await inRolledBackTransaction(async (other) => {
        await other.query("set local lock_timeout = '200ms'")
        return (await other.query("select id from public.discount_requests where id = $1 for update", [high])).rowCount
      })
      expect(free).toBe(1)
      await holder.query("rollback")
      await holder.query("begin")
      expect(await merging).toMatchObject({ kind: "linked", groupId: into.group })
    })
    for (const id of [aIntoC, cIntoA]) {
      expect((await requestsOf(id === aIntoC ? a.b : c.b)).find((r) => r.id === id)).toMatchObject({ state: "pending" })
    }
  })
})

describe("across groups", () => {
  test("a merge whose names differ is a request; a grant merges the groups and a refusal holds against a later match", async () => {
    const year = await yearWithSchedule()
    const left = await pair(year, father(), "STD 2", "KG 1")
    const right = await pair(year, father(), "FORM 1", "KG 1")
    const admissions = await signedIn(ADMISSIONS)

    expect(await linkSibling(admissions, { leadId: left.b, siblingOfLeadId: right.a })).toEqual({
      ok: false,
      error: { kind: "invalid", field: "sibling_of" },
    })
    // A lead alone, or in the same group, links instead.
    expect(await requestSiblingDiscount(admissions, { leadId: left.b, note: PROOF, requestId: randomUUID(), siblingOfLeadId: left.a })).toMatchObject({
      ok: false,
      error: { kind: "already-counts" },
    })

    const requestId = await ask(left.b, right.a)
    expect(await listPendingSiblingRequests(await signedIn(MANAGER))).toMatchObject({
      ok: true,
      data: expect.arrayContaining([expect.objectContaining({ id: requestId, acrossGroups: true, siblingOfLeadId: right.a })]),
    })
    await grant(requestId)
    for (const id of [left.a, left.b, right.a, right.b]) {
      expect((await membershipOf(id))?.group_id).toBe(right.group)
    }
    expect(await membershipOf(left.b)).toMatchObject({ basis: "granted" })
    expect(await membershipOf(left.a)).toMatchObject({ basis: "matched" })
    expect(await feeOf(right.a)).toMatchObject({ schoolFee: FORM1, discount: null })
    expect(await feeOf(left.a)).toMatchObject({ schoolFee: tenOff(STD2), discount: SIBLING })

    // Refused across groups: no name edit gets round it.
    const one = await pair(year, father())
    const two = await pair(year, father())
    await refuse(await ask(one.b, two.a))
    const twoName = await inRolledBackTransaction(
      async (sql) => (await sql.query<{ n: string }>("select father_full_name as n from public.leads where id = $1", [two.a])).rows[0].n,
    )
    await asSystem((sql) =>
      sql.query("update public.leads set father_full_name = $2, father_full_name_source = 'edited' where id = any($1)", [[one.a, one.b], twoName]),
    )
    for (const [from, to] of [
      [one.b, two.a],
      [one.a, two.b],
      [two.a, one.a],
    ]) {
      expect(await linkSibling(admissions, { leadId: from, siblingOfLeadId: to })).toEqual({
        ok: false,
        error: { kind: "invalid", field: "sibling_of" },
      })
    }
    expect((await membershipOf(one.a))?.group_id).toBe(one.group)
    expect((await membershipOf(two.a))?.group_id).toBe(two.group)

    // The names now match, so only the refused lead may ask again; that
    // request's grant lifts its refusal and merges the groups.
    expect(await requestSiblingDiscount(admissions, { leadId: one.a, note: PROOF, requestId: randomUUID(), siblingOfLeadId: two.a })).toMatchObject({
      ok: false,
      error: { kind: "invalid", reason: "names_match" },
    })
    await grant(await ask(one.b, two.a))
    for (const id of [one.a, one.b, two.a, two.b]) {
      expect((await membershipOf(id))?.group_id).toBe(two.group)
    }
    expect(await membershipOf(one.b)).toMatchObject({ basis: "granted" })
  })
})

describe("who may request and decide", () => {
  test("requesting needs leads.edit and a linked lead; deciding needs discounts.approve", async () => {
    const year = await yearWithSchedule()
    const { a } = await pair(year, father())
    const waiting = await waitingChild(year, a)
    const loose = await child(year, father(), "KG 1")
    const input = { leadId: waiting, note: PROOF, requestId: randomUUID() }

    expect(await requestSiblingDiscount(anonClient(), input)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await requestSiblingDiscount(await signedIn(ACCOUNTANT), input)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await requestSiblingDiscount(await signedIn(ADMISSIONS), { ...input, note: " " })).toMatchObject({
      ok: false,
      error: { kind: "invalid", field: "note" },
    })
    expect(await requestSiblingDiscount(await signedIn(ADMISSIONS), { ...input, leadId: loose })).toMatchObject({
      ok: false,
      error: { kind: "invalid", field: "sibling_of", reason: "not_linked" },
    })
    expect(await requestSiblingDiscount(await signedIn(ADMISSIONS), { ...input, leadId: a })).toEqual({
      ok: false,
      error: { kind: "already-counts" },
    })

    const made = await requestSiblingDiscount(await signedIn(ADMISSIONS), input)
    expect(made.ok).toBe(true)
    // A retry with the same id gets the same request.
    expect(await requestSiblingDiscount(await signedIn(ADMISSIONS), input)).toEqual(made)
    if (!made.ok) throw new Error("unreachable")

    expect(await decideSiblingRequest(await signedIn(ADMISSIONS), made.data, { decision: "grant" })).toEqual({ ok: false, error: "forbidden" })
    expect(await decideSiblingRequest(await signedIn(ACCOUNTANT), made.data, { decision: "grant" })).toEqual({ ok: false, error: "forbidden" })
    expect(await decideSiblingRequest(await signedIn(MANAGER), made.data, { decision: "refuse", reason: " " })).toEqual({
      ok: false,
      error: "invalid",
    })
    expect(await getLeadSiblingRequests(anonClient(), waiting)).toEqual({ ok: false, error: "forbidden" })
    expect(await listPendingSiblingRequests(await signedIn(ADMISSIONS))).toEqual({ ok: false, error: "forbidden" })

    await grant(made.data)
    // The same grant again is already done.
    expect(await decideSiblingRequest(await signedIn(MANAGER), made.data, { decision: "grant" })).toEqual({ ok: true, data: null })
  })
})

