import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  createRefusal,
  familyLine,
  recreateRefusal,
  statusOutcome,
} from "@/app/staff/agents/outcome"
import { changeAgentStatus, createAgent, getAgentFeeImpact, recreateAgent } from "@/lib/services/marketing-agents"

describe("switching an agent off and on, and retiring them", () => {

  it("gives staff a Swahili line for each family, with the fee the change leaves", () => {
    expect(familyLine({ feeNow: 40000, feeAfter: 50000 })).toBe(
      "Code ya punguzo mliyotumia haitoi punguzo kwa sasa. Ada ya usaili sasa ni TZS 50,000 kwa kila mtoto.",
    )
    expect(familyLine({ feeNow: 50000, feeAfter: 40000 })).toBe(
      "Code ya punguzo mliyotumia inatoa punguzo tena. Ada ya usaili sasa ni TZS 40,000 kwa kila mtoto.",
    )
  })
})

describe("a status change whose answer is lost", () => {
  // What PostgREST returns when the request or its answer never arrives.
  const transport = { message: "TypeError: fetch failed", details: "", hint: "", code: "" }
  const agent = { fullName: "Baraka Juma", code: "BJN-402" }
  function client(error: object) {
    return { rpc: async () => ({ data: null, error, status: 0 }) } as unknown as Parameters<typeof changeAgentStatus>[0]
  }

  it("is uncertain, and tells the Manager to reload and check the agent's status", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})
    const result = await changeAgentStatus(client(transport), "agent", "switch-off", "Left")
    expect(result).toEqual({ ok: false, error: "uncertain" })
    const message = statusOutcome({ ok: false, error: "uncertain" }, "switch-off", agent).message
    expect(message).not.toMatch(/Nothing was changed/)
    expect(message).toMatch(/[Rr]eload the page/)
    expect(message).toMatch(/status/)
    errorLog.mockRestore()
  })

  it("is uncertain for any error it doesn't know, such as an unreadable reply from a gateway", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})
    for (const error of [{ message: "<html>502 Bad Gateway</html>" }, { message: "deadlock detected", details: "", hint: "", code: "40P01" }]) {
      expect(await changeAgentStatus(client(error), "agent", "switch-off", "Left")).toEqual({ ok: false, error: "uncertain" })
    }
    errorLog.mockRestore()
  })

  it("keeps a known refusal certain", async () => {
    const refused = { message: "no_change", details: "", hint: "", code: "P0001" }
    expect(await changeAgentStatus(client(refused), "agent", "switch-off", "Left")).toEqual({ ok: false, error: "no-change" })
  })
})

describe("the fee impact of a large agent", () => {
  it("reads the whole list in one call, past the API's 1,000-row cap", async () => {
    const rows = Array.from({ length: 2345 }, (_, i) => ({
      lead_id: `lead-${i}`,
      admission_number: `A${i}`,
      student_name: "Pupil",
      class_name: "STD 3",
      contact_name: "Parent",
      contact_phone: "+255700000000",
      fee_now: 40000,
      fee_after: 50000,
    }))
    // The database answers one JSON array, one value however long. A second
    // call could read a different moment, so the list must come from one.
    const rpc = vi.fn(async () => ({ data: rows, error: null }))
    const client = { rpc } as unknown as Parameters<typeof getAgentFeeImpact>[0]
    const impact = await getAgentFeeImpact(client, "agent", "switch-off")
    expect(impact.ok && impact.data.families.map((family) => family.leadId)).toEqual(rows.map((row) => row.lead_id))
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith("agent_status_fee_impact", { agent_id: "agent", kind: "switched_off" })
  })
})

describe("creating an agent and Recreate (#189)", () => {
  function client(answer: { data?: unknown; error?: object | null }) {
    return { rpc: async () => ({ data: answer.data ?? null, error: answer.error ?? null }) } as unknown as Parameters<typeof createAgent>[0]
  }

  it("treats a lost answer to a save as uncertain, and tells the Manager to check before trying again", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})
    const lost = { message: "TypeError: fetch failed", details: "", hint: "", code: "" }
    expect(await createAgent(client({ error: lost }), { fullName: "x", phone: "y" })).toEqual({ ok: false, error: { kind: "uncertain" } })
    expect(await recreateAgent(client({ error: lost }), "old", { fullName: "x", phone: "y" }, "Wrong")).toEqual({
      ok: false,
      error: { kind: "uncertain" },
    })
    expect(createRefusal({ kind: "uncertain" }).message).toMatch(/[Rr]eload the page/)
    expect(createRefusal({ kind: "uncertain" }).message).not.toMatch(/Nothing was saved/)
    errorLog.mockRestore()
  })

  it("names another agent holding the email on Create and Recreate, and says only that anyone else's is in use", async () => {
    const agentHolds = { message: "email_taken", details: JSON.stringify({ email: "neema@example.test", holder: "agent", name: "Neema", code: "NE-101" }) }
    const someoneElse = { message: "email_taken", details: JSON.stringify({ email: "manager@example.test" }) }
    const created = await createAgent(client({ error: agentHolds }), { fullName: "x", phone: "y", email: "Neema@Example.test" })
    expect(created).toEqual({ ok: false, error: { kind: "email-taken", email: "neema@example.test", agent: { name: "Neema", code: "NE-101" } } })
    const recreated = await recreateAgent(client({ error: someoneElse }), "old", { fullName: "x", phone: "y", email: "manager@example.test" }, "Wrong")
    expect(recreated).toEqual({ ok: false, error: { kind: "email-taken", email: "manager@example.test", agent: null } })

    if (created.ok || recreated.ok) throw new Error("expected refusals")
    expect(createRefusal(created.error)).toEqual({ field: "email", message: "This email belongs to agent Neema (NE-101)." })
    expect(recreateRefusal(recreated.error)).toEqual({
      field: "email",
      message: "manager@example.test is already in use at Al-Rahmah. Use another email.",
    })
  })
})
