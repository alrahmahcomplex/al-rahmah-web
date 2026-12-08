import { randomInt, randomUUID } from "node:crypto"

import { beforeAll, describe, expect, test } from "vitest"

import type { Client } from "pg"

import { currentAdmissionYear } from "@/lib/school-calendar"

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ADMISSIONS, SEEDED_AGENT, SUPER_ADMIN } from "../support/fixtures"

// The agent's record page (#670): agent_record_students lists one agent's
// students for one admission year, only those in a school the caller can
// see, with the others as counts. Every agent, family and student is the
// test's own, invented, and rolled back.

const thisYear = currentAdmissionYear()
const lastYear = thisYear - 1

type Seeded = { agentId: string; code: string; leads: Record<string, string> }

function letters(n: number) {
  return Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
}

async function newAgent(sql: Client): Promise<{ id: string; code: string }> {
  const id = randomUUID()
  const code = `${letters(3)}-${randomInt(100, 1000)}`
  await sql.query(
    "insert into public.marketing_agents (id, full_name, phone, code, status, approved_at, approved_by) values ($1, $2, $3, $4, 'Approved', now(), $5)",
    [id, `REKODI WAKALA ${id.slice(0, 6)}`, `+2557${String(randomInt(0, 100_000_000)).padStart(8, "0")}`, code, SUPER_ADMIN.id],
  )
  return { id, code }
}

async function newLead(sql: Client, code: string, { className, year }: { className: string; year: number }): Promise<string> {
  const id = randomUUID()
  const contact = await sql.query<{ id: string }>(
    "insert into public.guardian_contacts (full_name, phone, origin) values ($1, $2, 'admission_form') returning id",
    [`MZAZI REKODI ${id.slice(0, 6)}`, `+2556${String(randomInt(0, 100_000_000)).padStart(8, "0")}`],
  )
  await sql.query(
    `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status,
                               guardian_contact_id, custodian_relationship, referral_code)
     select $1, free.number, $2, $3, $4, 'Day', 'Applied', $5, 'Mother', $6
     from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
           where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0'))
           order by random() limit 1) free`,
    [id, `MWANAFUNZI REKODI ${id.slice(0, 6)}`, className, year, contact.rows[0].id, code],
  )
  return id
}

// One agent with students in both schools across two years and a paid
// interview the code took 10,000 off.
async function seed(sql: Client): Promise<Seeded> {
  await sql.query("select public.set_audit_actor('system')")
  await sql.query("set local session_replication_role = replica")
  const { id: agentId, code } = await newAgent(sql)
  const leads = {
    primaryNow: await newLead(sql, code, { className: "STD 4", year: thisYear }),
    primaryLast: await newLead(sql, code, { className: "STD 2", year: lastYear }),
    secondaryNow: await newLead(sql, code, { className: "FORM 2", year: thisYear }),
    secondaryLast: await newLead(sql, code, { className: "FORM 1", year: lastYear }),
  }
  await sql.query(
    `insert into public.interviews (lead, serial_number, serial_year, registered_at, registered_by, fee_status, locked_amount, locked_discount_applied)
     values ($1, $2, $3, now(), $4, 'Paid', public.interview_fee(false) - 10000, true)`,
    [leads.primaryNow, randomInt(50_000, 99_999), thisYear, ADMISSIONS.id],
  )
  await sql.query("set local session_replication_role = origin")
  return { agentId, code, leads }
}

type Answer = {
  year: number
  years: { year: number; count: number }[]
  students: { id: string; fee_paid: boolean; amount_off: number; custodian_relationship: string }[]
  hidden: number
  hidden_total: number
}

async function read(sql: Client, agentId: string, year: number | null = null): Promise<Answer> {
  const { rows } = await sql.query<{ answer: Answer }>("select public.agent_record_students($1, $2) as answer", [agentId, year])
  return rows[0].answer
}

async function refusal(sql: Client, query: string, params: unknown[]): Promise<string | undefined> {
  await sql.query("savepoint try")
  try {
    await sql.query(query, params)
    return undefined
  } catch (error) {
    return (error as Error).message
  } finally {
    await sql.query("rollback to savepoint try")
  }
}

let primaryOnly: { id: string }

beforeAll(async () => {
  primaryOnly = await createThrowawayStaff(["leads.view", "school.primary"])
})

describe("agent_record_students", () => {
  test("lists only the students of a school the caller sees; the others are counts", async () => {
    const { seeded, answer } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await actAsStaff(sql, primaryOnly.id)
      return { seeded, answer: await read(sql, seeded.agentId, thisYear) }
    })
    expect(answer.students.map((s) => s.id)).toEqual([seeded.leads.primaryNow])
    expect(answer.years).toEqual([
      { year: thisYear, count: 1 },
      { year: lastYear, count: 1 },
    ])
    expect({ hidden: answer.hidden, hidden_total: answer.hidden_total }).toEqual({ hidden: 1, hidden_total: 2 })
  })

  test("a caller who sees both schools gets every student and nothing hidden", async () => {
    const { seeded, answer } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await actAsStaff(sql, SUPER_ADMIN.id)
      return { seeded, answer: await read(sql, seeded.agentId, thisYear) }
    })
    expect(answer.students.map((s) => s.id).sort()).toEqual([seeded.leads.primaryNow, seeded.leads.secondaryNow].sort())
    expect(answer.years).toEqual([
      { year: thisYear, count: 2 },
      { year: lastYear, count: 2 },
    ])
    expect({ hidden: answer.hidden, hidden_total: answer.hidden_total }).toEqual({ hidden: 0, hidden_total: 0 })
  })

  // A current student never carries a code (leads_current_student_no_code_check).
  test("defaults to the current admission year and reads another year", async () => {
    const { seeded, byDefault, last } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await actAsStaff(sql, SUPER_ADMIN.id)
      return { seeded, byDefault: await read(sql, seeded.agentId), last: await read(sql, seeded.agentId, lastYear) }
    })
    expect(byDefault.year).toBe(thisYear)
    expect(last.year).toBe(lastYear)
    expect(last.students.map((s) => s.id).sort()).toEqual([seeded.leads.primaryLast, seeded.leads.secondaryLast].sort())
  })

  test("gives the paid interview fee and what the code took off", async () => {
    const { seeded, answer } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await actAsStaff(sql, SUPER_ADMIN.id)
      return { seeded, answer: await read(sql, seeded.agentId, thisYear) }
    })
    const byId = Object.fromEntries(answer.students.map((s) => [s.id, s]))
    expect(byId[seeded.leads.primaryNow]).toMatchObject({ fee_paid: true, amount_off: 10000, custodian_relationship: "Mother" })
    expect(byId[seeded.leads.secondaryNow]).toMatchObject({ fee_paid: false, amount_off: 0 })
  })

  test("a paid interview at the full fee takes nothing off, and a newer unpaid retake counts as not paid", async () => {
    const { seeded, answer } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await sql.query("set local session_replication_role = replica")
      // The secondary student paid in full; the primary one is retaking, not yet paid.
      await sql.query(
        `insert into public.interviews (lead, serial_number, serial_year, registered_at, registered_by, fee_status, locked_amount, locked_discount_applied)
         values ($1, $2, $3, now(), $4, 'Paid', public.interview_fee(false), false)`,
        [seeded.leads.secondaryNow, randomInt(50_000, 99_999), thisYear, ADMISSIONS.id],
      )
      await sql.query(
        `insert into public.interviews (lead, serial_number, serial_year, registered_at, registered_by)
         values ($1, $2, $3, now() + interval '1 day', $4)`,
        [seeded.leads.primaryNow, randomInt(50_000, 99_999), thisYear, ADMISSIONS.id],
      )
      await sql.query("set local session_replication_role = origin")
      await actAsStaff(sql, SUPER_ADMIN.id)
      return { seeded, answer: await read(sql, seeded.agentId, thisYear) }
    })
    const byId = Object.fromEntries(answer.students.map((s) => [s.id, s]))
    expect(byId[seeded.leads.secondaryNow]).toMatchObject({ fee_paid: true, amount_off: 0 })
    expect(byId[seeded.leads.primaryNow]).toMatchObject({ fee_paid: false, amount_off: 0 })
  })

  test("a retired record lists the students carrying its code, and lead_count agrees", async () => {
    const { seeded, answer, count } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await sql.query("select public.record_agent_status_change($1, 'retired', 'Test: retired', null)", [seeded.agentId])
      await actAsStaff(sql, primaryOnly.id)
      const answer = await read(sql, seeded.agentId, thisYear)
      const { rows } = await sql.query<{ n: string }>(
        "select public.lead_count(a) as n from public.marketing_agents a where a.id = $1",
        [seeded.agentId],
      )
      return { seeded, answer, count: Number(rows[0].n) }
    })
    expect(answer.students.map((s) => s.id)).toEqual([seeded.leads.primaryNow])
    expect(answer.hidden_total).toBe(2)
    // The primary student of each year: the list's Applicants column counts
    // what the record lists.
    expect(count).toBe(answer.years.reduce((sum, y) => sum + y.count, 0))
    expect(count).toBe(2)
  })

  test("once Recreate gives the code to a new record, the students follow it there", async () => {
    const { seeded, retired, replacement } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      const replacementId = randomUUID()
      await sql.query("select public.record_agent_status_change($1, 'recreated', 'Test: recreated', $2)", [seeded.agentId, replacementId])
      await sql.query(
        "insert into public.marketing_agents (id, full_name, phone, code, status, approved_at, approved_by) values ($1, 'REKODI MPYA', $2, $3, 'Approved', now(), $4)",
        [replacementId, `+2557${String(randomInt(0, 100_000_000)).padStart(8, "0")}`, seeded.code, SUPER_ADMIN.id],
      )
      await actAsStaff(sql, SUPER_ADMIN.id)
      return { seeded, retired: await read(sql, seeded.agentId, thisYear), replacement: await read(sql, replacementId, thisYear) }
    })
    expect(retired.students).toEqual([])
    expect(retired.years).toEqual([])
    expect(retired.hidden_total).toBe(0)
    expect(replacement.students.map((s) => s.id).sort()).toEqual([seeded.leads.primaryNow, seeded.leads.secondaryNow].sort())
  })

  test("when the new record retires too, it alone keeps the students", async () => {
    const { seeded, first, second, counts } = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      const replacementId = randomUUID()
      await sql.query("select public.record_agent_status_change($1, 'recreated', 'Test: recreated', $2)", [seeded.agentId, replacementId])
      await sql.query(
        "insert into public.marketing_agents (id, full_name, phone, code, status, approved_at, approved_by) values ($1, 'REKODI MPYA', $2, $3, 'Approved', now(), $4)",
        [replacementId, `+2557${String(randomInt(0, 100_000_000)).padStart(8, "0")}`, seeded.code, SUPER_ADMIN.id],
      )
      await sql.query("select public.record_agent_status_change($1, 'retired', 'Test: retired', null)", [replacementId])
      await actAsStaff(sql, SUPER_ADMIN.id)
      const { rows } = await sql.query<{ id: string; n: string }>(
        "select a.id, public.lead_count(a) as n from public.marketing_agents a where a.id = any ($1::uuid[])",
        [[seeded.agentId, replacementId]],
      )
      return {
        seeded,
        first: await read(sql, seeded.agentId, thisYear),
        second: await read(sql, replacementId, thisYear),
        counts: Object.fromEntries(rows.map((r) => [r.id === seeded.agentId ? "first" : "second", Number(r.n)])),
      }
    })
    expect(first.students).toEqual([])
    expect(second.students.map((s) => s.id).sort()).toEqual([seeded.leads.primaryNow, seeded.leads.secondaryNow].sort())
    expect(counts).toEqual({ first: 0, second: 4 })
  })

  test("agent_record_leads is internal: no signed-in role, visitor or secret key may call it", async () => {
    const grants = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query(
        `select r.rolname, has_function_privilege(r.rolname, 'public.agent_record_leads(public.marketing_agents)', 'execute') as can
         from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role') order by r.rolname`,
      )
      return rows
    })
    expect(grants).toEqual([
      { rolname: "anon", can: false },
      { rolname: "authenticated", can: false },
      { rolname: "service_role", can: false },
    ])
  })

  // Every staff role holds leads.view (20270307100100_school_split_on.sql),
  // so the session refused is an agent's.
  test("refuses an agent's session", async () => {
    const agent = await (await signedIn(SEEDED_AGENT)).rpc("agent_record_students", { agent_id: SEEDED_AGENT.id, year: null })
    expect(agent.error?.message).toBe("not_permitted")
  })

  test("answers not_found for an unknown agent and invalid for a year out of range", async () => {
    const answers = await inRolledBackTransaction(async (sql) => {
      const seeded = await seed(sql)
      await actAsStaff(sql, SUPER_ADMIN.id)
      return {
        unknown: await refusal(sql, "select public.agent_record_students($1, null)", [randomUUID()]),
        tooEarly: await refusal(sql, "select public.agent_record_students($1, 1999)", [seeded.agentId]),
        tooLate: await refusal(sql, "select public.agent_record_students($1, 2101)", [seeded.agentId]),
      }
    })
    expect(answers).toEqual({ unknown: "not_found", tooEarly: "invalid", tooLate: "invalid" })
  })
})
