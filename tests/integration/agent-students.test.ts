import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { getAgentStudent, getAgentStudents } from "@/lib/services/agent-students"
import { changeAgentStatus } from "@/lib/services/marketing-agents"
import { currentAdmissionYear } from "@/lib/school-calendar"

import { agentWithLogin, studentInterview, studentLead, tanzaniaDaysAgo } from "../support/agent-students"
import { anonClient, signedIn } from "../support/db"
import { MANAGER } from "../support/fixtures"

// The students using an agent's Discount code (#195) against local Supabase.
// Every agent and lead here is the test's own, with invented names, numbers
// and example.test emails.

describe("the students using an agent's Discount code", () => {
  test("only the agent's own leads come back, in name order, with only the allowed fields", async () => {
    const agent = await agentWithLogin()
    const other = await agentWithLogin()
    await studentLead({ name: "Baraka Wangu", code: agent.code, status: "Visited", createdAt: "2026-09-02 09:00+03" })
    await studentLead({ name: "Amina Wangu", code: agent.code, createdAt: "2026-09-01 09:00+03" })
    await studentLead({ name: "Siyo Wangu", code: other.code })

    const year = currentAdmissionYear()
    const result = await getAgentStudents(await signedIn(agent), { search: "", limit: 20, offset: 0 })
    expect(result).toEqual({
      ok: true,
      data: {
        kind: "active",
        code: agent.code,
        phone: expect.stringMatching(/^\+255/),
        year,
        currentYear: year,
        total: 2,
        allTotal: 2,
        matched: 2,
        students: [
          expect.objectContaining({ name: "Amina Wangu", status: "Applied" }),
          {
            id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
            name: "Baraka Wangu",
            className: "STD 3",
            enrollmentYear: year,
            status: "Visited",
            notActive: false,
            lastChange: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            declinedReason: null,
            interviewRegistered: false,
            result: null,
          },
        ],
        steps: { Applied: 1, Visited: 1, Interviewed: 0, Enrolled: 0, Declined: 0 },
        years: [{ year, total: 2, enrolled: 0 }],
        reminders: expect.any(Array),
        recent: expect.any(Array),
        discount: 10000,
      },
    })

    // Searching for the other agent's student finds nothing.
    const probed = await getAgentStudents(await signedIn(agent), { search: "Siyo Wangu", limit: 20, offset: 0 })
    expect(probed).toMatchObject({ ok: true, data: { total: 2, matched: 0, students: [] } })
  })

  test("the raw function returns only allowed fields (with opaque UUID id) and no contact, note, or amount", async () => {
    const agent = await agentWithLogin()
    const id = await studentLead({ name: "Declined Wangu", code: agent.code, status: "Declined", closure: "Archived" })
    await studentInterview(id, { result: "Failed", score: 31.5, paid: true, registeredAt: "2026-09-05 09:00+03" })

    const { data, error } = await (await signedIn(agent)).rpc("agent_students", { search: null, page_limit: 20, page_offset: 0 })
    expect(error).toBeNull()
    const student = (data as { students: Record<string, unknown>[] }).students[0]
    expect(Object.keys(student).sort()).toEqual([
      "class_name",
      "declined_reason",
      "enrollment_year",
      "id",
      "interview_registered",
      "interview_result",
      "interview_score",
      "last_change",
      "not_active",
      "status",
      "student_name",
    ])
    expect(student).toMatchObject({
      id,
      status: "Declined",
      not_active: true,
      declined_reason: "Did not pass interview",
      interview_result: "Failed",
      interview_score: 31.5,
    })
    expect(JSON.stringify(data)).not.toMatch(/Staff-only explanation|Mzazi|\+2556|50000|Family requested closure/)
  })

  test("the result and score stay hidden until the interview fee is Paid, and a retake shows the latest", async () => {
    const agent = await agentWithLogin()
    const unpaid = await studentLead({ name: "Unpaid Wangu", code: agent.code, status: "Interviewed", createdAt: "2026-09-01 09:00+03" })
    await studentInterview(unpaid, { result: "Passed", score: 88, paid: false, registeredAt: "2026-09-05 09:00+03" })
    const retaken = await studentLead({ name: "Retaken Wangu", code: agent.code, status: "Interviewed", createdAt: "2026-09-02 09:00+03" })
    await studentInterview(retaken, { result: "Failed", score: 40, paid: true, registeredAt: "2026-09-03 09:00+03" })
    await studentInterview(retaken, { result: "Passed", score: 72.5, paid: true, registeredAt: "2026-09-20 09:00+03" })

    // An earlier interview was Paid, but the latest isn't yet: nothing shows.
    const retakeUnpaid = await studentLead({ name: "Retake Unpaid Wangu", code: agent.code, status: "Interviewed", createdAt: "2026-09-03 09:00+03" })
    await studentInterview(retakeUnpaid, { result: "Passed", score: 65, paid: true, registeredAt: "2026-09-03 09:00+03" })
    await studentInterview(retakeUnpaid, { result: "Failed", score: 20, paid: false, registeredAt: "2026-09-21 09:00+03" })

    const result = await getAgentStudents(await signedIn(agent), { search: "", limit: 20, offset: 0 })
    if (!result.ok || result.data.kind !== "active") throw new Error(JSON.stringify(result))
    const byName = Object.fromEntries(result.data.students.map((s) => [s.name, s]))
    expect(byName["Unpaid Wangu"]).toMatchObject({ interviewRegistered: true, result: null })
    expect(byName["Retaken Wangu"]).toMatchObject({ interviewRegistered: true, result: { outcome: "Passed", score: 72.5 } })
    expect(byName["Retake Unpaid Wangu"]).toMatchObject({ interviewRegistered: true, result: null })
  })

  test("a still-valid token after switch-off gets the state and no data, and after Retire nothing", async () => {
    const agent = await agentWithLogin()
    await studentLead({ name: "Hidden Wangu", code: agent.code })
    const client = await signedIn(agent)
    expect(await getAgentStudents(client, { search: "", limit: 20, offset: 0 })).toMatchObject({ ok: true, data: { kind: "active", total: 1 } })

    expect((await changeAgentStatus(await signedIn(MANAGER), agent.id, "switch-off", "Left the school")).ok).toBe(true)
    const off = await client.rpc("agent_students", { search: null, page_limit: 20, page_offset: 0 })
    expect(off).toMatchObject({ error: null, data: { state: "switched_off" } })
    expect(Object.keys(off.data as object)).toEqual(["state"])
    expect(await getAgentStudents(client, { search: "", limit: 20, offset: 0 })).toEqual({ ok: true, data: { kind: "switched-off" } })

    // Retiring detaches the login, so the same token no longer names an agent
    // at all and reads nothing.
    expect((await changeAgentStatus(await signedIn(MANAGER), agent.id, "retire", "Created wrongly")).ok).toBe(true)
    expect(await client.rpc("agent_students", { search: null, page_limit: 20, page_offset: 0 })).toMatchObject({ error: null, data: null })
  })
})

// The dashboard (#497): counts per step, who could use a reminder after the
// owner's waiting days (14 after applying, 14 after the visit, 7 after a
// Paid, Passed interview), one step at a time, and the code's amount.
describe("the agent dashboard's answer", () => {
  const at = (days: number) => `${tanzaniaDaysAgo(days)} 09:00+03`

  test("single-student lookup returns own student with reminder, and identical null for another agent's, missing, or malformed id", async () => {
    const agent = await agentWithLogin()
    const other = await agentWithLogin()
    const ownId = await studentLead({ name: "Single Own", code: agent.code, createdAt: at(20) })
    const otherId = await studentLead({ name: "Single Other", code: other.code, createdAt: at(20) })
    const client = await signedIn(agent)

    const own = await getAgentStudent(client, ownId)
    expect(own).toEqual({
      ok: true,
      data: {
        kind: "active",
        student: {
          id: ownId,
          name: "Single Own",
          className: "STD 3",
          enrollmentYear: currentAdmissionYear(),
          status: "Applied",
          notActive: false,
          lastChange: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          declinedReason: null,
          interviewRegistered: false,
          result: null,
          reminder: { step: "Applied", days: 20 },
        },
      },
    })
    expect(JSON.stringify(own)).not.toMatch(/Staff-only explanation|Mzazi|\+2556|50000/)

    // Another agent's student, a missing UUID, and a non-UUID all answer identically.
    const missing = await getAgentStudent(client, "00000000-0000-4000-8000-000000000999")
    const foreign = await getAgentStudent(client, otherId)
    const malformed = await getAgentStudent(client, "not-a-uuid")
    expect(foreign).toEqual({ ok: true, data: { kind: "active", student: null } })
    expect(missing).toEqual(foreign)
    expect(malformed).toEqual(foreign)

    // Staff and visitors get nothing.
    expect(await getAgentStudent(await signedIn(MANAGER), ownId)).toEqual({ ok: false, error: "not-agent" })
    const visitor = await anonClient().rpc("agent_student", { lead_id: ownId })
    expect(visitor.error?.code).toBe("42501")
  })
})
