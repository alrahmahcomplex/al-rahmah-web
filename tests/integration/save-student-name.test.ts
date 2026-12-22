import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from "vitest"

import { tanzaniaToday } from "@/lib/school-calendar"
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { getLeadFee } from "@/lib/services/lead-fees"
import { createLead, type LeadClass } from "@/lib/services/leads"
import { recordPayment } from "@/lib/services/school-fee-payments"
import { linkSibling } from "@/lib/services/sibling-groups"
import { saveStudentName } from "@/lib/services/student-name"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { claimFeeYear } from "../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, SUPER_ADMIN } from "../support/fixtures"
import { CANARY, CANARY_SETUP } from "./api-surface"

// The name sheet's sibling step (#797): save_student_name through its
// service. A father's-name change on a student whose sibling holds the same
// father's name asks where it goes, then saves the choice: for both, for
// this student only (out of the count, fees recomputed), or for this student
// with a Sibling request ("Same mother."). The fathers' names come from the
// students' names: "Kid Rabc Qdef" has the father "Rabc Qdef".

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(today.slice(0, 4))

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
const STD2 = 2_000_000
const tenOff = (fee: number) => fee - fee / 10

async function yearWithSchedule(): Promise<number> {
  const claim = await claimFeeYear()
  onTestFinished(claim.release)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`)
  return claim.year
}

// A father's name of two words no other test uses.
function father(): string {
  const word = () => randomUUID().replace(/[^a-f]/g, "").slice(0, 6).padEnd(6, "a")
  return `R${word()} Q${word()}`.toUpperCase()
}

async function child(
  year: number,
  fatherName: string,
  className: LeadClass = "STD 2",
  phone = `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}`,
  first = `KID${randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`,
): Promise<string> {
  const admissions = await signedIn(ADMISSIONS)
  const created = await createLead(admissions, {
    guardian: {
      contact: { fullName: `Name Step Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone },
    },
    student: { fullName: `${first} ${fatherName}`, className, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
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

async function feeOf(leadId: string) {
  const fee = await getLeadFee(await signedIn(ADMISSIONS), leadId)
  if (!fee.ok || fee.data.kind !== "fee") throw new Error(`no fee: ${JSON.stringify(fee)}`)
  return fee.data.schoolFee
}

// Two children of one father, linked, the first Enrolled: the second has the Sibling 10%.
async function family() {
  const year = await yearWithSchedule()
  const name = father()
  const enrolled = await child(year, name)
  const sister = await child(year, name)
  const linked = await linkSibling(await signedIn(ADMISSIONS), { leadId: sister, siblingOfLeadId: enrolled })
  if (!linked.ok || linked.data.kind !== "linked") throw new Error(`not linked: ${JSON.stringify(linked)}`)
  const paid = await recordPayment(await signedIn(ACCOUNTANT), enrolled, { type: "full_payment", amount: await feeOf(enrolled), paidOn: today }, randomUUID())
  if (!paid.ok) throw new Error(`payment failed: ${paid.error}`)
  expect(await feeOf(sister)).toBe(tenOff(STD2))
  return { name, enrolled, sister }
}

async function rowOf(leadId: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ father: string; basis: string | null }>(
      "select l.father_full_name as father, m.basis from public.leads l left join public.sibling_group_members m on m.lead_id = l.id where l.id = $1",
      [leadId],
    )
    return rows[0]
  })
}

async function siblingRequestsOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query<{ note: string; state: string }>("select note, state from public.discount_requests where lead_id = $1 and kind = 'sibling'", [leadId])).rows,
  )
}

describe("a father's-name change on a student with a sibling", () => {
  test("asks where the new name goes first, and saves nothing", async () => {
    const { name, enrolled, sister } = await family()
    const asked = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA" })
    expect(asked).toEqual({
      ok: false,
      error: { kind: "father-choice", fatherFullName: "ZAWADI OMARI JUMA", siblings: [expect.objectContaining({ leadId: enrolled, fatherFullName: name })] },
    })
    expect(await rowOf(sister)).toMatchObject({ father: name, basis: "matched" })
  })

  test("for both: every sibling takes the name, still siblings, fees unchanged", async () => {
    const { enrolled, sister } = await family()
    const saved = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA" }, { fatherChoice: "all", requestId: randomUUID() })
    expect(saved).toEqual({ ok: true, data: { assigneeCleared: null, siblingsWritten: 1, siblingIds: [enrolled], leftGroup: false, request: null } })
    expect(await rowOf(sister)).toMatchObject({ father: "ZAWADI OMARI JUMA", basis: "matched" })
    expect(await rowOf(enrolled)).toMatchObject({ father: "ZAWADI OMARI JUMA" })
    expect(await feeOf(sister)).toBe(tenOff(STD2))
  })

  test("for this student only: the sibling keeps the old name, the student leaves the count and pays the full fee", async () => {
    const { name, enrolled, sister } = await family()
    const saved = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA" }, { fatherChoice: "own", requestId: randomUUID() })
    expect(saved).toEqual({ ok: true, data: { assigneeCleared: null, siblingsWritten: 0, siblingIds: [enrolled], leftGroup: true, request: null } })
    expect(await rowOf(sister)).toMatchObject({ father: "ZAWADI OMARI JUMA", basis: "request_needed" })
    expect(await rowOf(enrolled)).toMatchObject({ father: name })
    expect(await feeOf(sister)).toBe(STD2)
    expect(await siblingRequestsOf(sister)).toEqual([])
  })

  test("for this student with a Sibling request: the request goes with the note Same mother.", async () => {
    const { name, enrolled, sister } = await family()
    const requestId = randomUUID()
    const saved = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA" }, { fatherChoice: "request", requestId })
    expect(saved).toEqual({ ok: true, data: { assigneeCleared: null, siblingsWritten: 0, siblingIds: [enrolled], leftGroup: true, request: "sent" } })
    expect(await rowOf(enrolled)).toMatchObject({ father: name })
    expect(await feeOf(sister)).toBe(STD2)
    expect(await siblingRequestsOf(sister)).toEqual([{ note: "Same mother.", state: "pending" }])
    // The same call again (a lost answer) changes nothing more.
    const again = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA" }, { fatherChoice: "request", requestId })
    expect(again).toMatchObject({ ok: true, data: { request: "sent" } })
    expect(await siblingRequestsOf(sister)).toHaveLength(1)
  })

  test("a name close to the sibling's is a choice too, never the typing-mistake question", async () => {
    const { name, sister } = await family()
    const close = name.slice(0, -1) + (name.endsWith("A") ? "B" : "A")
    const asked = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: close })
    expect(asked).toMatchObject({ ok: false, error: { kind: "father-choice" } })
    const saved = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: close }, { fatherChoice: "own", requestId: randomUUID() })
    expect(saved).toMatchObject({ ok: true, data: { leftGroup: true } })
  })

  test("a student with no sibling of that name saves at once, and a stale choice is refused", async () => {
    const year = await yearWithSchedule()
    const alone = await child(year, father())
    expect(await saveStudentName(await signedIn(ADMISSIONS), alone, { fatherFullName: "ZAWADI OMARI JUMA" })).toMatchObject({ ok: true })
    expect(
      await saveStudentName(await signedIn(ADMISSIONS), alone, { fatherFullName: "ZAWADI OMARI JUMAA" }, { fatherChoice: "all", requestId: randomUUID() }),
    ).toEqual({ ok: false, error: { kind: "siblings-changed" } })
  })

  test("a retry of a save whose answer was lost goes through, with the name the screen showed", async () => {
    const { name, enrolled, sister } = await family()
    const change = { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: name }
    for (const fatherChoice of ["all", "all"] as const) {
      expect(await saveStudentName(await signedIn(ADMISSIONS), sister, change, { fatherChoice, requestId: randomUUID() })).toMatchObject({ ok: true })
    }
    expect(await rowOf(enrolled)).toMatchObject({ father: "ZAWADI OMARI JUMA" })

    const other = await family()
    const requestId = randomUUID()
    const asked = { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: other.name }
    expect(await saveStudentName(await signedIn(ADMISSIONS), other.sister, asked, { fatherChoice: "request", requestId })).toMatchObject({ ok: true, data: { request: "sent" } })
    expect(await saveStudentName(await signedIn(ADMISSIONS), other.sister, asked, { fatherChoice: "request", requestId })).toMatchObject({ ok: true, data: { request: "sent" } })
    expect(await siblingRequestsOf(other.sister)).toHaveLength(1)
  })

  test("a save from a screen that showed an older father's name is refused, null included", async () => {
    const { name, sister } = await family()
    expect(await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: "SOMEONE ELSE" })).toEqual({
      ok: false,
      error: { kind: "father-changed" },
    })
    expect(await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: null })).toEqual({
      ok: false,
      error: { kind: "father-changed" },
    })
    expect(await rowOf(sister)).toMatchObject({ father: name, basis: "matched" })
  })

  test("a retry with a different choice after a lost answer is refused, never reported as saved", async () => {
    const own = await family()
    const change = { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: own.name }
    const ownId = randomUUID()
    expect(await saveStudentName(await signedIn(ADMISSIONS), own.sister, change, { fatherChoice: "own", requestId: ownId })).toMatchObject({ ok: true })
    expect(await saveStudentName(await signedIn(ADMISSIONS), own.sister, change, { fatherChoice: "own", requestId: ownId })).toMatchObject({ ok: true })
    for (const fatherChoice of ["all", "request"] as const) {
      expect(await saveStudentName(await signedIn(ADMISSIONS), own.sister, change, { fatherChoice, requestId: randomUUID() })).toEqual({
        ok: false,
        error: { kind: "siblings-changed" },
      })
    }
    expect(await rowOf(own.enrolled)).toMatchObject({ father: own.name })
    expect(await siblingRequestsOf(own.sister)).toEqual([])

    const request = await family()
    const sent = { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: request.name }
    const requestId = randomUUID()
    expect(await saveStudentName(await signedIn(ADMISSIONS), request.sister, sent, { fatherChoice: "request", requestId })).toMatchObject({ ok: true })
    expect(await saveStudentName(await signedIn(ADMISSIONS), request.sister, sent, { fatherChoice: "own", requestId })).toEqual({
      ok: false,
      error: { kind: "siblings-changed" },
    })

    const all = await family()
    const both = { fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: all.name }
    expect(await saveStudentName(await signedIn(ADMISSIONS), all.sister, both, { fatherChoice: "all", requestId: randomUUID() })).toMatchObject({ ok: true })
    expect(await saveStudentName(await signedIn(ADMISSIONS), all.sister, both, { fatherChoice: "own", requestId: randomUUID() })).toEqual({
      ok: false,
      error: { kind: "siblings-changed" },
    })
  })

  test("a duplicate student name after the siblings' names were written undoes them all", async () => {
    const { name, enrolled, sister } = await family()
    const phone = await inRolledBackTransaction(
      async (sql) =>
        (await sql.query<{ phone: string }>("select g.phone from public.leads l join public.guardian_contacts g on g.id = l.guardian_contact_id where l.id = $1", [sister])).rows[0].phone,
    )
    await child(await yearWithSchedule(), "ZAWADI OMARI JUMA", "STD 4", phone, "KIDDUP")
    const saved = await saveStudentName(
      await signedIn(ADMISSIONS),
      sister,
      { fullName: "KIDDUP ZAWADI OMARI JUMA", fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: name },
      { fatherChoice: "all", requestId: randomUUID() },
    )
    expect(saved).toMatchObject({ ok: false, error: { kind: "duplicate" } })
    expect(await rowOf(sister)).toMatchObject({ father: name, basis: "matched" })
    expect(await rowOf(enrolled)).toMatchObject({ father: name })
    expect(await feeOf(sister)).toBe(tenOff(STD2))
  })

  test("a refused Sibling request undoes the name save with it", async () => {
    const first = await family()
    const requestId = randomUUID()
    const change = (before: string) => ({ fatherFullName: "ZAWADI OMARI JUMA", fatherBefore: before })
    expect(await saveStudentName(await signedIn(ADMISSIONS), first.sister, change(first.name), { fatherChoice: "request", requestId })).toMatchObject({ ok: true })
    // The same request id on another student: the request is refused after the name changed.
    const { name, sister } = await family()
    expect(await saveStudentName(await signedIn(ADMISSIONS), sister, change(name), { fatherChoice: "request", requestId })).toEqual({
      ok: false,
      error: { kind: "request-refused" },
    })
    expect(await rowOf(sister)).toMatchObject({ father: name, basis: "matched" })
    expect(await feeOf(sister)).toBe(tenOff(STD2))
    expect(await siblingRequestsOf(sister)).toEqual([])
  })

  test("a student-name-only save from a screen that showed an older father's name is refused", async () => {
    const year = await yearWithSchedule()
    const name = father()
    const alone = await child(year, name)
    expect(await saveStudentName(await signedIn(ADMISSIONS), alone, { fatherFullName: "ALI HASSAN HAMISI", fatherBefore: name })).toMatchObject({ ok: true })
    for (const fatherBefore of [name, null]) {
      expect(await saveStudentName(await signedIn(ADMISSIONS), alone, { fullName: `FATMA ${name}`, fatherBefore })).toEqual({ ok: false, error: { kind: "father-changed" } })
    }
    expect(await rowOf(alone)).toMatchObject({ father: "ALI HASSAN HAMISI" })
  })

  test("a corrected student name moves a derived father's name, and asks first", async () => {
    const { name, enrolled, sister } = await family()
    const asked = await saveStudentName(await signedIn(ADMISSIONS), sister, { fullName: "KIDABC ZAWADI OMARI", fatherBefore: name })
    expect(asked).toMatchObject({ ok: false, error: { kind: "father-choice", fatherFullName: "ZAWADI OMARI" } })
    expect(await rowOf(sister)).toMatchObject({ father: name, basis: "matched" })
    const saved = await saveStudentName(await signedIn(ADMISSIONS), sister, { fullName: "KIDABC ZAWADI OMARI", fatherBefore: name }, { fatherChoice: "all", requestId: randomUUID() })
    expect(saved).toMatchObject({ ok: true, data: { siblingsWritten: 1, leftGroup: false } })
    expect(await rowOf(enrolled)).toMatchObject({ father: "ZAWADI OMARI" })
    // Its retry, after a lost answer, goes through.
    expect(
      await saveStudentName(await signedIn(ADMISSIONS), sister, { fullName: "KIDABC ZAWADI OMARI", fatherBefore: name }, { fatherChoice: "all", requestId: randomUUID() }),
    ).toMatchObject({ ok: true })
  })

  test("a member counting by a Manager's grant is never asked and stays in the count", async () => {
    const { name, sister } = await family()
    await asSystem((sql) => sql.query("update public.sibling_group_members set basis = 'granted' where lead_id = $1", [sister]))
    const close = name.slice(0, -1) + (name.endsWith("A") ? "B" : "A")
    const saved = await saveStudentName(await signedIn(ADMISSIONS), sister, { fatherFullName: close, fatherBefore: name })
    expect(saved).toMatchObject({ ok: true, data: { leftGroup: false } })
    expect(await rowOf(sister)).toMatchObject({ father: close, basis: "granted" })
  })

  test("a caller without leads.edit is refused", async () => {
    const { sister } = await family()
    expect(await saveStudentName(await signedIn(ACCOUNTANT), sister, { fatherFullName: "ZAWADI OMARI JUMA" })).toEqual({ ok: false, error: { kind: "forbidden" } })
  })
})

// School split (ADR 0011): the canary (FORM 2, secondary) and her brother
// (STD 3) share a father and a sibling group. A staff member who sees only
// the primary school changes the brother's father's name.
describe("a sibling in a school the caller can't see", () => {
  let sql: Client
  let primaryOnly: string
  let superAdmin: string
  const NEW_NAME = "HAMISI JUMA KANARA"

  beforeAll(async () => {
    sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await sql.connect()
    const { rows } = await sql.query<{ name: string }>("select name from public.permissions where name not in ('school.secondary', 'audit.view') order by position")
    const staff = await createThrowawayStaff(rows.map((row) => row.name))
    primaryOnly = (await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [staff.id])).rows[0].user_id
    superAdmin = (await sql.query<{ user_id: string }>("select user_id from public.staff_members where email = $1", [SUPER_ADMIN.email])).rows[0].user_id
  })

  afterAll(async () => {
    await sql?.end()
  })

  // One call as `userId` on the canary's family, all rolled back.
  async function call(userId: string, choice: string | null) {
    await sql.query("begin")
    try {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(CANARY_SETUP)
      await sql.query("update public.sibling_group_members set basis = 'matched' where lead_id = $1", [CANARY.leadId])
      await sql.query(
        "insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at) select $1, group_id, false, 'matched', 'sibling_link', now() from public.sibling_group_members where lead_id = $2 " +
          "on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at",
        [CANARY.siblingId, CANARY.leadId],
      )
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })])
      await sql.query("set local role authenticated")
      try {
        const { rows } = await sql.query<{ answer: Record<string, unknown> }>(
          "select public.save_student_name($1, jsonb_build_object('father_full_name', $2::text), $3, gen_random_uuid()) as answer",
          [CANARY.siblingId, NEW_NAME, choice],
        )
        const after = await sql.query<{ father: string }>("select father_full_name as father from public.leads where id = $1", [CANARY.leadId])
        return { answer: rows[0].answer, canaryFather: after.rows[0]?.father ?? null }
      } catch (error) {
        return { refused: (error as Error).message, detail: (error as { detail?: string }).detail ?? null }
      }
    } finally {
      await sql.query("rollback")
    }
  }

  test("for both is refused whole; the caller is never shown the hidden sister", async () => {
    expect(await call(primaryOnly, "all")).toEqual({ refused: "sibling_not_seen", detail: null })
    // No step to ask: the only sibling is hidden, so the name saves as this student's own.
    const plain = await call(primaryOnly, null)
    expect(plain).toMatchObject({ answer: { result: "updated", left_group: true, sibling_ids: [] } })
  })

  test("the Super Admin, who sees both, is asked and can write both", async () => {
    const asked = await call(superAdmin, null)
    expect(asked).toMatchObject({ refused: "father_name_choice" })
    expect(JSON.parse((asked as { detail: string }).detail).siblings).toEqual([expect.objectContaining({ lead_id: CANARY.leadId })])
    expect(await call(superAdmin, "all")).toMatchObject({ answer: { result: "updated", siblings_written: 1 }, canaryFather: NEW_NAME })
  })
})
