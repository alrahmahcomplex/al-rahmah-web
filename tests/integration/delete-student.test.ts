import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionYears } from "@/lib/admission-form"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { createLead, type LeadClass } from "@/lib/services/leads"
import { recordPayment } from "@/lib/services/school-fee-payments"
import { linkSibling } from "@/lib/services/sibling-groups"

import { actAsStaff, asSystem, createThrowawayStaff, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../support/fixtures"
import { asOwner, daysAgo, named, open, placements, refusal, streamYears, thisYear, today } from "../support/streams"

// Delete a student (#646, spec #644, ADR 0012): delete_student takes the
// student and everything about them in one transaction and leaves one audit
// line. Every name is made up. The children are committed through the
// services; everything else, the delete included, happens inside a
// transaction that is rolled back.

const yearAndClasses = streamYears()

const KG1 = 1_100_000
const tenOff = (fee: number) => fee - fee / 10

let DELETER: FixtureStaff
let NO_MONEY: FixtureStaff
let PRIMARY_ONLY: FixtureStaff
let HEAD: FixtureStaff
beforeAll(async () => {
  DELETER = await createThrowawayStaff(["records.delete", "leads.view", "payments.view"])
  NO_MONEY = await createThrowawayStaff(["records.delete", "leads.view"])
  PRIMARY_ONLY = await createThrowawayStaff(["records.delete", "leads.view", "payments.view", "school.primary"])
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
})

const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

// A father's name of two words no other test uses.
function father(): string {
  const word = () =>
    randomUUID()
      .replace(/[^a-f]/g, "")
      .slice(0, 6)
      .padEnd(6, "a")
  return `F${word()} H${word()}`
}

/** A child who passed their interview, in `year` and `className`, paid `paidDaysAgo` days ago if given, on a new contact or on `contactId`. */
async function kid(year: number, className: LeadClass, fatherName: string, paidDaysAgo?: number, contactId?: string): Promise<string> {
  const admissions = await signedIn(ADMISSIONS)
  const created = await createLead(admissions, {
    guardian: contactId
      ? { contactId }
      : { contact: { fullName: `Delete Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone: phone() } },
    student: {
      fullName: `Kid${randomUUID().slice(0, 6)} ${fatherName}`,
      className,
      enrollmentYear: thisYear + 1,
      dayOrBoarding: "Day",
    },
    start: { kind: "walk-in", visitDate: daysAgo(1) },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  const registered = await registerForInterview(admissions, id)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const recorded = await recordInterviewResult(admissions, registered.data.interviewId, { interviewDate: today, result: "Passed", score: 80 })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [id, year]))
  if (paidDaysAgo !== undefined) {
    const paid = await recordPayment(
      await signedIn(ACCOUNTANT),
      id,
      {
        type: "initial_deposit",
        amount: 300_000,
        paidOn: daysAgo(paidDaysAgo),
      },
      randomUUID(),
    )
    if (!paid.ok) throw new Error(`payment failed: ${JSON.stringify(paid.error)}`)
  }
  return id
}

/** Three children: X and W wait for one seat of `className` (X paid first); S, a cheaper brother of X's on another contact, has 10% off. */
async function family() {
  const {
    year,
    classes: [className],
  } = await yearAndClasses(1, ["FORM 1", "FORM 2", "FORM 3"])
  const name = father()
  const x = await kid(year, className as LeadClass, name, 10)
  const w = await kid(year, className as LeadClass, father(), 5)
  const s = await kid(year, "KG 1", name)
  const linked = await linkSibling(await signedIn(ADMISSIONS), {
    leadId: s,
    siblingOfLeadId: x,
  })
  if (!linked.ok) throw new Error(`link failed: ${JSON.stringify(linked.error)}`)
  return { year, className, x, w, s }
}

type Lead = {
  id: string
  student_name: string
  admission_number: string
  guardian_contact_id: string
  class_name: string
}

async function lead(sql: Client, id: string): Promise<Lead> {
  const { rows } = await sql.query<Lead>(
    "select id, student_name, admission_number, guardian_contact_id, class_name::text from public.leads where id = $1",
    [id],
  )
  return rows[0]
}

async function schoolFee(sql: Client, id: string): Promise<number> {
  const { rows } = await sql.query<{ fee: number }>("select school_fee as fee from public.lead_fee_amounts($1)", [id])
  return rows[0].fee
}

const DELETE = "select public.delete_student($1, $2, $3, $4) as d"

type Preview = {
  kind: string
  name: string
  confirm_text: string
  identity: Record<string, unknown>
  deleted: Record<string, unknown>[]
  kept: Record<string, unknown>[]
  audit_id?: number
}

/** delete_student as `staff`. Leaves `sql` acting as the database owner. */
async function remove(
  sql: Client,
  staff: { id: string },
  id: string,
  confirm: string,
  dryRun = false,
  reason = "Entered twice by mistake",
): Promise<Preview> {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
  try {
    return (await sql.query<{ d: Preview }>(DELETE, [id, reason, confirm, dryRun])).rows[0].d
  } finally {
    await asOwner(sql)
  }
}

/** What `staff` is refused with, or "no refusal". Leaves `sql` acting as the database owner. */
async function refused(sql: Client, staff: { id: string }, params: unknown[]): Promise<string> {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
  try {
    return await refusal(sql, DELETE, params)
  } finally {
    await asOwner(sql)
  }
}

// ---------------------------------------------------------------------------
// The registry, read the way the delete must honour it.
// ---------------------------------------------------------------------------

type Registered = {
  table: string
  column: string
  how: string
  array: boolean
}

async function registry(sql: Client): Promise<Registered[]> {
  const { rows } = await sql.query<Registered>(
    `select replace(r.table_name::regclass::text, 'public.', '') as table, r.column_name as column, r.how,
            format_type(a.atttypid, a.atttypmod) like '%[]' as array
     from public.record_delete_tables r
     join pg_attribute a on a.attrelid = r.table_name and a.attname = r.column_name
     where r.kind = 'student'
     order by 1, 2`,
  )
  return rows
}

// The registry's names are its own rows and columns, never input.
const holds = (r: Registered) => (r.array ? `t.${r.column}::text[] && $1::text[]` : `t.${r.column}::text = any ($1::text[])`)
// The line the delete writes stays: the audit keeps it.
const notTheLine = (r: Registered) => (r.table === "audit_log" ? " and t.action <> 'record_deleted'" : "")

/** Every row the delete takes, by table: the rows of the tables registered `deleted` that hold the ids, followed until no new id turns up. */
async function closure(sql: Client, rows: Registered[], start: string[]): Promise<Map<string, Set<string>>> {
  const ids = new Set(start)
  const found = new Map<string, Set<string>>()
  for (let grew = true; grew;) {
    grew = false
    for (const r of rows.filter((row) => row.how === "deleted")) {
      const { rows: hit } = await sql.query<{ key: string; id: string | null }>(
        `select coalesce(to_jsonb(t) ->> 'id', to_jsonb(t) ->> 'submission_key', to_jsonb(t) ->> 'lead_id') as key,
                to_jsonb(t) ->> 'id' as id
         from public.${r.table} t where ${holds(r)}${notTheLine(r)}`,
        [[...ids]],
      )
      const keys = found.get(r.table) ?? new Set<string>()
      for (const row of hit) {
        keys.add(row.key)
        if (row.id && !ids.has(row.id) && /^[0-9a-f-]{36}$/.test(row.id)) {
          ids.add(row.id)
          grew = true
        }
      }
      found.set(r.table, keys)
    }
  }
  return found
}

describe("delete_student", () => {
  test("takes a row from every table the registry names, leaves one audit line, frees the seat and recomputes the sibling's fee", async () => {
    const { year, className, x, w, s } = await family()
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      expect(await open(sql, year, className, "A", "Mixed", 1)).toMatchObject({
        placed: 1,
      })
      await asOwner(sql)
      expect(await placements(sql, [x, w])).toEqual({ [x]: "A", [w]: null })

      const target = await lead(sql, x)
      const brother = await lead(sql, s)
      expect(await schoolFee(sql, s)).toBe(tenOff(KG1))
      const { rows: payment } = await sql.query<{ id: string }>("select id from public.school_fee_payments where lead_id = $1", [x])
      const paymentId = payment[0].id
      const staff = ADMISSIONS.id

      // The rows the services don't make here, written straight in. Triggers
      // are off while they go in, the checks still hold.
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("set local session_replication_role = replica")
      const first = randomUUID()
      const next = randomUUID()
      const request = randomUUID()
      const lost = randomUUID()
      await sql.query("insert into public.follow_ups (id, lead_id, due_on) values ($1, $2, $3)", [first, x, today])
      await sql.query(
        "insert into public.follow_ups (id, lead_id, due_on, replaces_id, replaced_due_on, change_reason) values ($1, $2, $3, $4, $3, 'A test')",
        [next, x, today, first],
      )
      await sql.query(
        `insert into public.follow_up_records (lead_id, follow_up_id, kind, outcome, comment, method, contacted_by, contacted_at, next_follow_up_id)
         values ($1, $2, 'contact', 'next_date', 'Called the mother', 'Phone call', $4, now(), $3)`,
        [x, first, next, staff],
      )
      await sql.query("insert into public.reopening_requests (lead_id, source, reason, requested_by) values ($1, 'lead', 'A test', $2)", [x, staff])
      await sql.query(
        `insert into public.payment_adjustments (payment_id, lead_id, reason, payment_type, amount, paid_on, recorded_by)
         values ($1, $2, 'Wrong amount', 'initial_deposit', 300000, current_date, $3)`,
        [paymentId, x, staff],
      )
      await sql.query(
        "insert into public.fee_announcements (lead_id, payment_id, channel, template_id, announced_by) values ($1, $2, 'copy', 'fee_announcement_v1', $3)",
        [x, paymentId, staff],
      )
      await sql.query(
        `insert into public.re_applications (lead_id, submission_key, contact_name, relationship, phone_as_sent, phone, student_name,
                                             class_name, enrollment_year, day_or_boarding)
         values ($1, $2, 'DELETE PARENT', 'Mother', '0712000000', public.normalize_phone('0712000000'), $3, $4, $5, 'Day')`,
        [x, randomUUID(), target.student_name, className, year],
      )
      await sql.query("insert into public.discount_requests (id, lead_id, kind, note, requested_by) values ($1, $2, 'staff_child', 'A test', $3)", [
        request,
        x,
        staff,
      ])
      await sql.query("insert into public.discount_reminders (request_id, reminded_by, reminded_on) values ($1, $2, $3)", [request, staff, today])
      await sql.query(
        "insert into public.sibling_proof_asks (request_id, channel, template_id, asked_by) values ($1, 'whatsapp', 'whatsapp_sibling_proof_v1', $2)",
        [request, staff],
      )
      // A request of the brother's naming X: withdrawn by the delete.
      const brotherRequest = randomUUID()
      await sql.query(
        `insert into public.discount_requests (id, lead_id, kind, note, requested_by, sibling_of_lead_id, group_id)
         select $1, $2, 'sibling', 'A test', $3, $4, m.group_id from public.sibling_group_members m where m.lead_id = $2`,
        [brotherRequest, s, staff, x],
      )
      // The group invitation went to the brother too: it stays his.
      await sql.query(
        `insert into public.whatsapp_group_invitations (lead_id, enrollment_year, url, template_version, channel, sibling_lead_ids, sent_by)
         values ($1, $2, 'https://chat.whatsapp.com/DeleteTest', 'group_invitation_v1', 'copy', $3, $4)`,
        [x, year, [s], staff],
      )
      await sql.query(
        `insert into public.sibling_fee_edits (request_id, lead_id, staff_id, value, reason, old_result, old_source, new_result, new_source, changes)
         values ($1, $2, $3, 'automatic', 'data_entry_correction', 'none', 'auto', 'none', 'auto', '[]')`,
        [randomUUID(), x, staff],
      )
      await sql.query("insert into public.stream_requests (enrollment_year, class_name, lead_id, requested_by) values ($1, $2, $3, $4)", [
        year,
        className,
        x,
        staff,
      ])
      await sql.query(
        "insert into public.applicant_assignees (lead_id, staff_id, assigned_by) select $1, $2, $2 where not exists (select 1 from public.applicant_assignees where lead_id = $1)",
        [x, staff],
      )
      await sql.query(
        `insert into public.lost_seats (id, lead_id, enrollment_year, class_name, stream_takes, taken_by_lead_id, taken_by_payment_id, rule, cleared_at, cleared_cause)
         values ($1, $2, $3, $4, 'Mixed', $5, $6, 'orange', now(), 'placed')`,
        [lost, x, year, className, w, paymentId],
      )
      await sql.query(
        "insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, lost_seat_id, called_by, request_id) values ($1, $2, 'lost', 'leaves', $3, $4, $5)",
        [x, year, lost, staff, randomUUID()],
      )
      await sql.query(
        "insert into public.school_fee_refunds (lead_id, lost_seat_id, amount, refunded_on, recorded_by, request_id) values ($1, $2, 1000, $3, $4, $5)",
        [x, lost, today, staff, randomUUID()],
      )
      await sql.query("insert into public.seat_sync_queue (lead_id, cause) values ($1, 'payment')", [x])
      await sql.query(
        "insert into public.kept_code_discounts (lead_id, kind, code, amount_off, holder_name) values ($1, 'promo', 'DELTEST', 0, 'A HOLDER')",
        [x],
      )
      // Three forms: one on X's parent naming only X, one naming only X, and
      // one on X's parent naming X and the brother. The last stays, without
      // the parent.
      const SUBMIT =
        "insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes) values ($1::uuid, md5($1::text) || md5($1::text), $2, $3, $4)"
      await sql.query(SUBMIT, [randomUUID(), 1, target.guardian_contact_id, JSON.stringify({ "0": { lead_id: x } })])
      await sql.query(SUBMIT, [randomUUID(), 1, null, JSON.stringify({ "0": { lead_id: x } })])
      const sharedForm = randomUUID()
      await sql.query(SUBMIT, [
        sharedForm,
        2,
        target.guardian_contact_id,
        JSON.stringify({
          "0": { lead_id: x, full_name: target.student_name, admission_number: target.admission_number, result: "created" },
          "1": { lead_id: s, full_name: "THE BROTHER", admission_number: "ADMSN-00000", result: "created" },
        }),
      ])
      await sql.query(
        `insert into public.lead_fee_profiles (lead_id, enrolled_trigger, enrolled_on, enrolled_trigger_payment_id) values ($1, 'payment', current_date, $2)
         on conflict (lead_id) do update set enrolled_trigger = 'payment', enrolled_on = current_date, enrolled_trigger_payment_id = excluded.enrolled_trigger_payment_id`,
        [x, paymentId],
      )
      // W's parent waits to be matched to X's, and the brother's group came
      // from X's parent's legacy Family.
      await sql.query(
        "update public.guardian_contacts set pending_family_match_id = $1 where id = (select guardian_contact_id from public.leads where id = $2)",
        [target.guardian_contact_id, w],
      )
      await sql.query(
        "update public.sibling_groups set legacy_contact_id = $1 where id = (select group_id from public.sibling_group_members where lead_id = $2)",
        [target.guardian_contact_id, s],
      )
      await sql.query("set local session_replication_role = origin")

      // Every table the registry deletes from holds a row of X's.
      const rows = await registry(sql)
      const before = await closure(sql, rows, [x, target.guardian_contact_id])
      const empty = [...before].filter(([, keys]) => keys.size === 0).map(([table]) => table)
      expect(empty).toEqual([])
      // And every column it clears points at X or X's parent somewhere.
      const unheld: string[] = []
      for (const r of rows.filter((row) => row.how === "cleared")) {
        const held = await sql.query(`select 1 from public.${r.table} t where ${holds(r)} limit 1`, [[x, target.guardian_contact_id]])
        if (held.rowCount === 0) unheld.push(`${r.table}.${r.column}`)
      }
      expect(unheld).toEqual([])
      const { rows: lastLine } = await sql.query<{ id: string }>("select coalesce(max(id), 0) as id from public.audit_log")

      const answer = await remove(sql, DELETER, x, target.student_name.toLowerCase())

      // Nothing of X's is left, and nothing points at a row that went but
      // the history pointers the registry leaves dangling.
      const after = await closure(sql, rows, [x, target.guardian_contact_id])
      expect([...after].filter(([, keys]) => keys.size > 0).map(([table, keys]) => `${table}: ${keys.size}`)).toEqual([])
      const gone = [x, target.guardian_contact_id, ...[...before.values()].flatMap((keys) => [...keys])]
      for (const r of rows.filter((row) => row.how !== "dangling")) {
        const { rows: still } = await sql.query(`select 1 from public.${r.table} t where ${holds(r)}${notTheLine(r)} limit 1`, [gone])
        expect(still, `${r.table}.${r.column}`).toEqual([])
      }

      // One line about X: the delete's, with the money.
      const { rows: lines } = await sql.query<{
        id: string
        action: string
        new_values: Record<string, unknown>
      }>("select id, action, new_values from public.audit_log where id > $1 and (lead_id = $2 or row_id = $2)", [lastLine[0].id, x])
      expect(lines.map((l) => l.action)).toEqual(["record_deleted"])
      expect(String(answer.audit_id)).toBe(lines[0].id)
      expect(lines[0].new_values).toMatchObject({
        kind: "student",
        name: target.student_name,
        number: target.admission_number,
        reason: "Entered twice by mistake",
        custodian_deleted: true,
        school_fees: { count: 1, total: 300_000, refunded: 1000 },
      })

      // The Admission Number is never given again.
      const retired = await sql.query("select 1 from public.retired_codes where kind = 'admission_number' and value = $1", [target.admission_number])
      expect(retired.rowCount).toBe(1)

      // The seat goes to the next child waiting; the brother pays in full.
      expect(await placements(sql, [w])).toEqual({ [w]: "A" })
      expect(await schoolFee(sql, s)).toBe(KG1)
      const { rows: why } = await sql.query<{ cause: string }>("select cause from public.lead_sibling_results where lead_id = $1", [s])
      expect(why[0].cause).toBe("student_deleted")

      const { rows: form } = await sql.query("select contact_id from public.admission_submissions where submission_key = $1", [sharedForm])
      expect(form).toEqual([{ contact_id: null }])
      // It keeps X's place, so a resend doesn't register X again, but not X's name or number.
      const { rows: kept } = await sql.query<{ outcomes: Record<string, unknown> }>(
        "select outcomes from public.admission_submissions where submission_key = $1",
        [sharedForm],
      )
      expect(kept[0].outcomes).toEqual({
        "0": { lead_id: x, result: "created", deleted: true },
        "1": { lead_id: s, full_name: "THE BROTHER", admission_number: "ADMSN-00000", result: "created" },
      })
      expect(JSON.stringify(kept[0].outcomes)).not.toContain(target.student_name)

      // W's parent, who waited on X's, is a Family of their own.
      const { rows: waiting } = await sql.query(
        "select g.pending_family_match_id from public.guardian_contacts g join public.leads l on l.guardian_contact_id = g.id where l.id = $1",
        [w],
      )
      expect(waiting).toEqual([{ pending_family_match_id: null }])

      // The brother keeps his invitation; his request waiting on X is withdrawn.
      const invitation = await sql.query("select 1 from public.whatsapp_group_invitations where lead_id = $1 and url like '%DeleteTest'", [s])
      expect(invitation.rowCount).toBe(1)
      const { rows: withdrawn } = await sql.query<{ state: string }>("select state::text from public.discount_requests where id = $1", [
        brotherRequest,
      ])
      expect(withdrawn[0].state).toBe("withdrawn")

      // The answer the screen shows.
      expect(answer.deleted).toContainEqual(
        expect.objectContaining({
          item: "payments",
          count: 1,
          total: 300_000,
          refunds: 1,
          refunded: 1000,
        }),
      )
      expect(answer.deleted).toContainEqual(
        expect.objectContaining({
          item: "seat",
          year,
          class: className,
          waiting: false,
        }),
      )
      expect(answer.deleted).toContainEqual(expect.objectContaining({ item: "custodian" }))
      expect(answer.kept).toContainEqual(
        expect.objectContaining({
          item: "sibling",
          lead_id: s,
          name: brother.student_name,
          hidden: false,
          fee_changes: true,
          fee_before: tenOff(KG1),
          fee_after: KG1,
        }),
      )

      // Done once: a second try is refused.
      expect(await refused(sql, DELETER, [x, "Again", target.student_name, false])).toBe("already_deleted")
      // To staff who can't see X's school, a deleted student is no student at all.
      expect(await refused(sql, PRIMARY_ONLY, [x, "Again", target.student_name, false])).toBe("not_found")
    })
  })

  test("a brother on the same parent: the parent stays, the brother's fee is worked out again, and the answer names him", async () => {
    const {
      year,
      classes: [className],
    } = await yearAndClasses(1, ["FORM 1", "FORM 2", "FORM 3"])
    const name = father()
    const x = await kid(year, className as LeadClass, name, 10)
    const contact = await inRolledBackTransaction(async (sql) => (await lead(sql, x)).guardian_contact_id)
    const b = await kid(year, "KG 1", name, undefined, contact)
    const linked = await linkSibling(await signedIn(ADMISSIONS), { leadId: b, siblingOfLeadId: x, siblingFatherFullName: name })
    if (!linked.ok || linked.data.kind !== "linked") throw new Error(`link failed: ${JSON.stringify(linked)}`)
    await inRolledBackTransaction(async (sql) => {
      const target = await lead(sql, x)
      const brother = await lead(sql, b)
      expect(brother.guardian_contact_id).toBe(contact)
      expect(await schoolFee(sql, b)).toBe(tenOff(KG1))

      const answer = await remove(sql, DELETER, x, target.student_name)

      const { rows: parent } = await sql.query("select 1 from public.guardian_contacts where id = $1", [contact])
      expect(parent).toHaveLength(1)
      expect(await schoolFee(sql, b)).toBe(KG1)
      const { rows: why } = await sql.query<{ cause: string }>("select cause from public.lead_sibling_results where lead_id = $1", [b])
      expect(why[0].cause).toBe("student_deleted")
      expect(answer.deleted.map((d) => d.item)).not.toContain("custodian")
      expect(answer.kept).toContainEqual(expect.objectContaining({ item: "custodian", children: [brother.student_name] }))
      expect(answer.kept).toContainEqual(expect.objectContaining({ item: "sibling", lead_id: b, fee_before: tenOff(KG1), fee_after: KG1 }))
      const { rows: line } = await sql.query<{ new_values: Record<string, unknown> }>(
        "select new_values from public.audit_log where action = 'record_deleted' and row_id = $1",
        [x],
      )
      expect(line[0].new_values).toMatchObject({ custodian_deleted: false })
    })
  })

  test("a dry run answers what would go and changes nothing; money only for payments.view", async () => {
    const { x, s } = await family()
    await inRolledBackTransaction(async (sql) => {
      const target = await lead(sql, x)
      const { rows: lines } = await sql.query<{ n: string }>("select count(*) as n from public.audit_log where lead_id = $1", [x])

      const preview = await remove(sql, DELETER, x, "", true, "")
      expect(preview).toMatchObject({
        kind: "student",
        name: target.student_name,
        confirm_text: target.student_name,
      })
      expect(preview.audit_id).toBeUndefined()
      expect(preview.deleted).toContainEqual(expect.objectContaining({ item: "payments", count: 1, total: 300_000 }))
      expect(preview.kept).toContainEqual(
        expect.objectContaining({
          lead_id: s,
          fee_before: tenOff(KG1),
          fee_after: KG1,
          fee_changes: true,
        }),
      )

      // Nothing changed.
      expect((await lead(sql, x)).id).toBe(x)
      expect(await schoolFee(sql, s)).toBe(tenOff(KG1))
      const { rows: again } = await sql.query<{ n: string }>("select count(*) as n from public.audit_log where lead_id = $1", [x])
      expect(again[0].n).toBe(lines[0].n)
      const retired = await sql.query("select 1 from public.retired_codes where value = $1", [target.admission_number])
      expect(retired.rowCount).toBe(0)
      const { rows: setting } = await sql.query<{ s: string | null }>("select current_setting('records.deleting', true) as s")
      expect(setting[0].s ?? "").toBe("")

      // Without payments.view: counts, no amounts.
      const quiet = await remove(sql, NO_MONEY, x, "", true, "")
      expect(quiet.deleted).toContainEqual(expect.objectContaining({ item: "payments", count: 1, total: null }))
      const sibling = quiet.kept.find((k) => k.lead_id === s)
      expect(sibling).toMatchObject({
        fee_changes: true,
        fee_before: null,
        fee_after: null,
      })
    })
  })

  test("a brother in a school the staff member can't see shows as name and class only", async () => {
    const { x, s } = await family()
    await inRolledBackTransaction(async (sql) => {
      const brother = await lead(sql, x)
      const preview = await remove(sql, PRIMARY_ONLY, s, "", true, "")
      expect(preview.kept).toContainEqual({
        item: "sibling",
        name: brother.student_name,
        class: brother.class_name,
        school: "secondary",
        hidden: true,
      })
      expect(JSON.stringify(preview.kept)).not.toContain(x)
    })
  })

  test("refusals: no permission, another school, no reason, the wrong name, no such student", async () => {
    const { x } = await family()
    await inRolledBackTransaction(async (sql) => {
      const target = await lead(sql, x)
      expect(await refused(sql, ADMISSIONS, [x, "Reason", target.student_name, false])).toBe("not_permitted")
      expect(await refused(sql, PRIMARY_ONLY, [x, "Reason", target.student_name, false])).toBe("no_access")
      expect(await refused(sql, PRIMARY_ONLY, [x, "Reason", target.student_name, true])).toBe("no_access")
      expect(await refused(sql, DELETER, [x, "  ", target.student_name, false])).toBe("reason_required")
      expect(await refused(sql, DELETER, [x, "Reason", `${target.student_name} X`, false])).toBe("confirm_mismatch")
      expect(await refused(sql, DELETER, [randomUUID(), "Reason", "Anyone", false])).toBe("not_found")
      expect((await lead(sql, x)).id).toBe(x)
    })
  })
})

describe("delete_student beside the current-student import", () => {
  test("an import holding the family gives busy after a few seconds, not a deadlock", async () => {
    const { year, x } = await family()
    const holderSql = new Client({
      connectionString: process.env.SUPABASE_DB_URL,
    })
    const deleterSql = new Client({
      connectionString: process.env.SUPABASE_DB_URL,
    })
    await holderSql.connect()
    await deleterSql.connect()
    try {
      const target = await inRolledBackTransaction((sql) => lead(sql, x))
      const { rows: contact } = await deleterSql.query<{ phone: string }>("select phone from public.guardian_contacts where id = $1", [
        target.guardian_contact_id,
      ])

      // The import names X's parent, so it holds X's Family until it commits.
      await holderSql.query("begin")
      await actAsStaff(holderSql, HEAD.id)
      const row = {
        sheet_row: 2,
        class: "STD 3",
        stream: null,
        first_name: "Mwanafunzi",
        middle_name: "Wa",
        last_name: `X${randomUUID().slice(0, 8).toUpperCase()}`,
        gender: "Boy",
        day_or_boarding: null,
        parent_name: "DELETE PARENT",
        parent_phone: contact[0].phone,
      }
      const { rows: checked } = await holderSql.query<{
        c: { rows: { sheet_row: number; verdict: unknown }[] }
      }>("select public.check_current_student_import($1, $2::jsonb) as c", [year, JSON.stringify([row])])
      await holderSql.query("select public.confirm_current_student_import($1, 'current students.xlsx', 1, $2::jsonb)", [
        year,
        JSON.stringify([{ ...row, expected: checked[0].c.rows[0].verdict }]),
      ])

      await deleterSql.query("begin")
      await actAsStaff(deleterSql, DELETER.id)
      const started = Date.now()
      const answer = await refusal(deleterSql, DELETE, [x, "Reason", target.student_name, false])
      expect(answer).toBe("busy")
      expect(Date.now() - started).toBeLessThan(10_000)
    } finally {
      await deleterSql.query("rollback").catch(() => {})
      await holderSql.query("rollback").catch(() => {})
      await deleterSql.end()
      await holderSql.end()
    }
  })
})

describe("delete_student beside a change to the student", () => {
  /** Holds X's row with `change` made and not yet committed, starts the delete, then commits: the delete checks the locked row. */
  async function changedWhileWaiting(staff: { id: string }, id: string, confirm: string, change: string): Promise<string> {
    const changer = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    const deleter = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await changer.connect()
    await deleter.connect()
    try {
      await changer.query("begin")
      await changer.query("select public.set_audit_actor('system')")
      await changer.query(change, [id])
      await deleter.query("begin")
      await actAsStaff(deleter, staff.id)
      const answer = refusal(deleter, DELETE, [id, "Entered twice", confirm, false])
      // The delete has passed its first checks and waits for the row.
      await new Promise((resolve) => setTimeout(resolve, 700))
      await changer.query("commit")
      return await answer
    } finally {
      await deleter.query("rollback").catch(() => {})
      await changer.query("rollback").catch(() => {})
      await deleter.end()
      await changer.end()
    }
  }

  test("a student renamed while the delete waited is refused: the name typed no longer matches", async () => {
    const { x } = await family()
    const target = await inRolledBackTransaction((sql) => lead(sql, x))
    const renamed = `${target.student_name} RENAMED`
    expect(
      await changedWhileWaiting(DELETER, x, target.student_name, `update public.leads set student_name = '${renamed}' where id = $1`),
    ).toBe("confirm_mismatch")
    await inRolledBackTransaction(async (sql) => expect((await lead(sql, x)).student_name).toBe(renamed))
  })

  test("a student moved to a school the staff member can't see while the delete waited is refused", async () => {
    const { s } = await family()
    const target = await inRolledBackTransaction((sql) => lead(sql, s))
    expect(await changedWhileWaiting(PRIMARY_ONLY, s, target.student_name, "update public.leads set class_name = 'FORM 1' where id = $1")).toBe(
      "no_access",
    )
    await inRolledBackTransaction(async (sql) => expect((await lead(sql, s)).class_name).toBe("FORM 1"))
  })
})

describe("delete_student and a resent Admission form", () => {
  test("a resend after one child was deleted answers the brother's number, leaves the deleted child out and registers no one again", async () => {
    // The delete is committed here: the form service reads through the API.
    const committed = async <T>(work: (sql: Client) => Promise<T>): Promise<T> => {
      const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
      await sql.connect()
      try {
        await sql.query("begin")
        const result = await work(sql)
        await sql.query("commit")
        return result
      } catch (error) {
        await sql.query("rollback").catch(() => {})
        throw error
      } finally {
        await sql.end()
      }
    }
    const [, nextYear] = admissionYears()
    const name = father()
    const sent = {
      submissionKey: randomUUID(),
      parent: { fullName: "Delete Form Parent", relationship: "Mother" as const, phone: phone() },
      children: [
        { fullName: `Gone${randomUUID().slice(0, 6)} ${name}`, className: "KG 2" as const, enrollmentYear: nextYear, dayOrBoarding: "Day" as const },
        { fullName: `Stays${randomUUID().slice(0, 6)} ${name}`, className: "KG 1" as const, enrollmentYear: nextYear, dayOrBoarding: "Day" as const },
      ],
    }
    const first = await submitAdmissionForm(secretClient(), sent)
    if (!first.ok) throw new Error(`setup failed: ${JSON.stringify(first.error)}`)
    const [gone, stays] = first.data

    const goneId = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ id: string }>("select id from public.leads where admission_number = $1", [gone.admissionNumber])
      return rows[0].id
    })
    await committed(async (sql) => remove(sql, DELETER, goneId, (await lead(sql, goneId)).student_name))

    // The same form again: the brother's number, as before; the deleted child left out.
    const again = await submitAdmissionForm(secretClient(), sent)
    expect(again).toEqual({ ok: true, data: [stays] })
    // An edited form on the same key: the earlier send, without the deleted child.
    const edited = await submitAdmissionForm(secretClient(), { ...sent, children: [sent.children[1]] })
    expect(edited).toEqual({ ok: false, error: { kind: "already-sent", children: [stays], complete: true } })

    await inRolledBackTransaction(async (sql) => {
      const { rows: registered } = await sql.query("select 1 from public.leads where upper(student_name) = upper($1)", [sent.children[0].fullName])
      expect(registered).toHaveLength(0)
      const { rows: brother } = await sql.query("select 1 from public.leads where admission_number = $1", [stays.admissionNumber])
      expect(brother).toHaveLength(1)
      const { rows: form } = await sql.query<{ outcomes: Record<string, Record<string, unknown>> }>(
        "select outcomes from public.admission_submissions where submission_key = $1",
        [sent.submissionKey],
      )
      expect(form[0].outcomes["0"]).toEqual({ lead_id: goneId, result: "created", deleted: true })
      expect(form[0].outcomes["1"]).toMatchObject({ admission_number: stays.admissionNumber })
    })
  })
})
