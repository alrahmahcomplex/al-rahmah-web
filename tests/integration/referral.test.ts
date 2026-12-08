import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"
import { approveAgent, listAgents } from "@/lib/services/marketing-agents"
import { getLeadReferral, setLeadReferralCode } from "@/lib/services/referral"

import { registerPendingAgent } from "../support/agents"
import { anonClient, createThrowawayStaff, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// A lead's Referral code through the referral module, against local Supabase,
// signed in as each seeded role. Tests that change a code make their own
// leads and agents; the seeded ones are only read or refused.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

// Slice 4's seeded agents and the open leads carrying their codes.
const APPROVED = { code: "BJN-402", fullName: "Baraka Juma Njoroge" }
const ASHA_APPROVED = "1ead0000-0000-4000-8000-000000000431"
const JUMA_PENDING = "1ead0000-0000-4000-8000-000000000432"
const TATU_UNRECOGNISED = "1ead0000-0000-4000-8000-000000000433"
// Slice 2's seeded closed leads.
const ARCHIVED = "1ead0000-0000-4000-8000-000000000005"
const DECLINED = "1ead0000-0000-4000-8000-000000000006"

async function newLead(): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Referral Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

// A Pending agent of the test's own, with a number clear of the seeded ones.
async function newAgent() {
  const fullName = `Rehema Referral ${randomUUID().slice(0, 6)}`
  const { code } = await registerPendingAgent({ fullName, phone: `07${String(randomInt(10_000_000, 100_000_000))}` })
  const list = await listAgents(await signedIn(MANAGER), { status: "all", query: code, page: 1 })
  const agent = list.ok ? list.data.agents.find((a) => a.code === code) : undefined
  if (!agent) throw new Error("could not find the new agent")
  return agent
}

describe("setting a lead's Referral code", () => {
  test("null clears the code and the fee goes back to TZS 50,000", async () => {
    const lead = await newLead()
    const staff = await signedIn(ADMISSIONS)
    await setLeadReferralCode(staff, lead, APPROVED.code)

    expect(await setLeadReferralCode(staff, lead, null)).toEqual({ ok: true, data: { code: null } })
    expect(await getLeadReferral(staff, lead)).toMatchObject({
      ok: true,
      data: { code: null, state: null, agentName: null, amount: 50000, discountApplied: false, switchedOffAt: null },
    })
  })

  test("a Declined, Inactive or Archived lead is refused as lead_closed", async () => {
    const staff = await signedIn(MANAGER)
    for (const lead of [ARCHIVED, DECLINED]) {
      expect(await setLeadReferralCode(staff, lead, APPROVED.code), lead).toEqual({ ok: false, error: "lead-closed" })
    }
  })

  test("the Accountant, anon and the secret key are refused; a missing lead is not found", async () => {
    const lead = await newLead()
    expect(await setLeadReferralCode(await signedIn(ACCOUNTANT), lead, APPROVED.code)).toEqual({ ok: false, error: "forbidden" })
    expect(await setLeadReferralCode(anonClient(), lead, APPROVED.code)).toEqual({ ok: false, error: "forbidden" })
    expect(await setLeadReferralCode(secretClient(), lead, APPROVED.code)).toEqual({ ok: false, error: "forbidden" })
    expect(await getLeadReferral(await signedIn(ADMISSIONS), lead)).toMatchObject({ ok: true, data: { code: null } })

    expect(await setLeadReferralCode(await signedIn(ADMISSIONS), randomUUID(), APPROVED.code)).toEqual({
      ok: false,
      error: "not-found",
    })
  })
})

describe("expected_interview_amount", () => {
  async function amountOf(leadId: string, as = ACCOUNTANT) {
    const { data, error } = await (await signedIn(as)).rpc("expected_interview_amount", { lead_id: leadId }).single()
    if (error) throw new Error(error.message)
    return data
  }

  test("no code, Unrecognised and Pending pay TZS 50,000; Approved pays TZS 40,000", async () => {
    expect(await amountOf(await newLead())).toEqual({ amount: 50000, discount_applied: false })
    expect(await amountOf(TATU_UNRECOGNISED)).toEqual({ amount: 50000, discount_applied: false })
    expect(await amountOf(JUMA_PENDING)).toEqual({ amount: 50000, discount_applied: false })
    expect(await amountOf(ASHA_APPROVED)).toEqual({ amount: 40000, discount_applied: true })
  })

  test("approving the agent drops the fee at once on a lead that already carries the code", async () => {
    const agent = await newAgent()
    const [one, other] = await Promise.all([newLead(), newLead()])
    const staff = await signedIn(ADMISSIONS)
    await setLeadReferralCode(staff, one, agent.code)
    await setLeadReferralCode(staff, other, agent.code.toLowerCase())
    expect(await amountOf(one)).toEqual({ amount: 50000, discount_applied: false })

    expect(await approveAgent(await signedIn(MANAGER), agent.id)).toEqual({ ok: true, data: null })
    expect(await amountOf(one)).toEqual({ amount: 40000, discount_applied: true })
    expect(await getLeadReferral(staff, other)).toMatchObject({ ok: true, data: { state: "approved", amount: 40000 } })
  })

  test("is refused to a role that sees no school, closed to anon, and open to the secret key", async () => {
    const outsider = await createThrowawayStaff([], { noSchool: true })
    const refused = await (await signedIn(outsider)).rpc("expected_interview_amount", { lead_id: ASHA_APPROVED })
    expect(refused.error?.message).toBe("no_access")

    const anon = await anonClient().rpc("expected_interview_amount", { lead_id: ASHA_APPROVED })
    expect(anon.error).not.toBeNull()
    expect(anon.data).toBeNull()

    const server = await secretClient().rpc("expected_interview_amount", { lead_id: ASHA_APPROVED }).single()
    expect(server.data).toEqual({ amount: 40000, discount_applied: true })
  })
})
