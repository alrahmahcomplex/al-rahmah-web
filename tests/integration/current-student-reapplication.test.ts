import { createHash, randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test } from "vitest"

import { addCurrentStudent } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { type FixtureStaff } from "../support/fixtures"
import { asOwner } from "../support/streams"

// The re-application of a current student (#590, slice C5; prototype Seat Map
// Build 2 v3): an Admission form naming a current student with no parent on
// file is matched by full name, class and year, recorded as a Re-application
// on that student, and Not this child makes the application the form would
// have made. Every name and number is made up, and everything runs in a
// rolled-back transaction.

// A year no test claims: the students need no fee schedule or stream here.
const YEAR = 2040

let EDITOR: FixtureStaff
let VIEWER: FixtureStaff
let HEAD: FixtureStaff
beforeAll(async () => {
  EDITOR = await createThrowawayStaff(["leads.view", "leads.edit"])
  VIEWER = await createThrowawayStaff(["leads.view"])
  // Removes current students who leave the school.
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
})

// A leading 7 keeps it clear of the seeded 700 000 numbers.
const phone = () => `07${String(randomInt(10_000_000, 100_000_000))}`
const tag = () => randomUUID().slice(0, 8).toUpperCase()

type Sent = { contact: Record<string, unknown>; student: Record<string, unknown> }
type Outcome = { result: string; lead_id: string; admission_number: string; re_application_id?: string }

function form(name: string, className: string, overrides: { phone?: string; year?: number; whatsapp?: string; code?: string } = {}): Sent {
  return {
    contact: {
      full_name: "MZAZI WA MAJARIBIO",
      relationship: "Mother",
      phone: overrides.phone ?? phone(),
      ...(overrides.whatsapp ? { whatsapp: overrides.whatsapp } : {}),
    },
    student: {
      full_name: name,
      class_name: className,
      enrollment_year: overrides.year ?? YEAR,
      day_or_boarding: "Boarding",
      gender: "Girl",
      ...(overrides.code ? { discount_code: overrides.code, notice_version: "form_v2" } : {}),
    },
  }
}

/** Sends one form's children as the Admission form does, through the secret key. Leaves `sql` acting as the owner. */
async function send(sql: Client, children: Sent[], key = randomUUID()): Promise<Outcome[]> {
  await asOwner(sql)
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })])
  await sql.query("set local role service_role")
  const hash = createHash("sha256").update(key).digest("hex")
  const outcomes: Outcome[] = []
  try {
    for (const [index, child] of children.entries()) {
      const { rows } = await sql.query<{ r: Outcome }>("select public.submit_admission_form_child($1, $2, $3, $4, $5, $6) as r", [
        key,
        hash,
        children.length,
        index,
        child.contact,
        child.student,
      ])
      outcomes.push(rows[0].r)
    }
  } finally {
    await asOwner(sql)
  }
  return outcomes
}

/** Calls `fn(re_application_id)` as `staff`: its answer, or the refusal. Leaves `sql` acting as the owner. */
async function callAs<T>(sql: Client, staff: { id: string } | "anon", fn: string, id: string) {
  await asOwner(sql)
  if (staff === "anon") {
    await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })])
    await sql.query("set local role anon")
  } else {
    await actAsStaff(sql, staff.id)
  }
  await sql.query("savepoint call")
  try {
    const { rows } = await sql.query<{ r: T }>(`select public.${fn}($1::uuid) as r`, [id])
    await sql.query("release savepoint call")
    return { ok: true as const, data: rows[0].r }
  } catch (error) {
    await sql.query("rollback to savepoint call")
    const { message, detail } = error as { message: string; detail?: string }
    return { ok: false as const, refused: message, detail }
  } finally {
    await asOwner(sql)
  }
}

async function reApplication(sql: Client, id: string) {
  const { rows } = await sql.query<{
    lead_id: string
    matched_by: string
    sent_form: Sent | null
    differing_fields: string[]
    reviewed_by: string | null
    not_this_child_by: string | null
    not_this_child_lead_id: string | null
  }>(
    `select lead_id, matched_by, sent_form, differing_fields, reviewed_by, not_this_child_by, not_this_child_lead_id
     from public.re_applications where id = $1`,
    [id],
  )
  return rows[0]
}

async function lead(sql: Client, id: string) {
  const { rows } = await sql.query<{
    admission_number: string
    student_name: string
    class_name: string
    enrollment_year: number
    day_or_boarding: string
    status: string
    gender: string | null
    current_student: boolean
    returning_family_reapplied: boolean
    guardian_contact_id: string | null
    relationship: string | null
    referral_code: string | null
    referral_notice_version: string | null
    full_name: string | null
    phone: string | null
    whatsapp: string | null
    pending: string | null
  }>(
    `select l.admission_number, l.student_name, l.class_name::text, l.enrollment_year, l.day_or_boarding::text, l.status::text,
            l.gender::text, l.current_student, l.returning_family_reapplied, l.guardian_contact_id,
            l.custodian_relationship::text as relationship, l.referral_code, l.referral_notice_version,
            g.full_name, g.phone, g.whatsapp, g.pending_family_match_id as pending
     from public.leads l left join public.guardian_contacts g on g.id = l.guardian_contact_id
     where l.id = $1`,
    [id],
  )
  return rows[0]
}

const stored = async (sql: Client, number: string) => (await sql.query<{ p: string }>("select public.normalize_phone($1) as p", [number])).rows[0].p

describe("an Admission form naming a current student with no parent on file", () => {
  test("is a Re-application on that student, matched by full name, class and year, and writes nothing onto the record", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `ZAWADI ${tag()} JUMA`
      const student = await addCurrentStudent(sql, YEAR, "FORM 2", { name })
      const before = await lead(sql, student)

      // The same name typed in other case and spacing: the existing match's key.
      const [outcome] = await send(sql, [form(`  ${name.toLowerCase().replace(" ", "   ")} `, "FORM 2")])
      expect(outcome).toMatchObject({ result: "re_applied", lead_id: student, admission_number: before.admission_number })

      const entry = await reApplication(sql, outcome.re_application_id!)
      expect(entry.matched_by).toBe("name")
      expect(entry.sent_form?.student).toMatchObject({ class_name: "FORM 2", enrollment_year: YEAR })
      // The parent sent differs from none on file, so staff can Apply it.
      expect(entry.differing_fields).toEqual(expect.arrayContaining(["contact_name", "relationship", "phone", "day_or_boarding"]))
      // No Returning family flag, no Boy/Girl from a form that may be another child's.
      expect(await lead(sql, student)).toEqual(before)

      const created = await sql.query("select 1 from public.leads where student_name_key = public.normalize_student_name($1)", [name])
      expect(created.rowCount).toBe(1)
    })
  })

  test("is a new application when the class or the year differs, or when two current students share the name", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `NURU ${tag()} ALLY`
      const only = await addCurrentStudent(sql, YEAR, "FORM 2", { name })
      const [otherClass] = await send(sql, [form(name, "FORM 3")])
      const [otherYear] = await send(sql, [form(name, "FORM 2", { year: YEAR + 1 })])
      expect(otherClass.result).toBe("created")
      expect(otherYear.result).toBe("created")
      expect([otherClass.lead_id, otherYear.lead_id]).not.toContain(only)

      const twin = `ASHA ${tag()} SAID`
      await addCurrentStudent(sql, YEAR, "STD 5", { name: twin, label: "A" })
      await addCurrentStudent(sql, YEAR, "STD 5", { name: twin, label: "B" })
      const [ambiguous] = await send(sql, [form(twin, "STD 5")])
      expect(ambiguous.result).toBe("created")
    })
  })

  test("a current student with a parent on file keeps the name and phone match", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `HAMISI ${tag()} OMARI`
      const parentPhone = phone()
      await sql.query("select public.set_audit_actor('system')")
      const contact = await sql.query<{ id: string }>(
        "insert into public.guardian_contacts (full_name, phone, origin) values ('MZAZI WA FAILI', $1, 'front_desk') returning id",
        [await stored(sql, parentPhone)],
      )
      const student = await addCurrentStudent(sql, YEAR, "FORM 1", { name, contactId: contact.rows[0].id })

      const [otherPhone] = await send(sql, [form(name, "FORM 1")])
      expect(otherPhone.result).toBe("created")

      const [samePhone] = await send(sql, [form(name, "FORM 1", { phone: parentPhone })])
      expect(samePhone).toMatchObject({ result: "re_applied", lead_id: student })
      expect((await reApplication(sql, samePhone.re_application_id!)).matched_by).toBe("phone")
    })
  })

  test("a withdrawn import is never matched", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `MWAJUMA ${tag()} SELEMANI`
      const student = await addCurrentStudent(sql, YEAR, "STD 2", { name })
      await sql.query("select set_config('app.current_student_path', 'withdraw', true)")
      await sql.query(
        `update public.leads set current_student_withdrawn = true, status = 'Declined', declined_reason = 'Other',
           declined_explanation = 'Import withdrawn', declined_at = now(), status_before_decline = 'Interviewed'
         where id = $1`,
        [student],
      )
      await sql.query("select set_config('app.current_student_path', '', true)")
      const [outcome] = await send(sql, [form(name, "STD 2")])
      expect(outcome.result).toBe("created")
    })
  })
})

describe("Apply on a current student with no parent on file", () => {
  test("gives the student the parent the form sent, with the relationship, under leads.edit only", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `SALMA ${tag()} HASSANI`
      const student = await addCurrentStudent(sql, YEAR, "FORM 2", { name })
      const sentPhone = phone()
      const sentWhatsapp = phone()
      const [outcome] = await send(sql, [form(name, "FORM 2", { phone: sentPhone, whatsapp: sentWhatsapp })])
      const id = outcome.re_application_id!

      expect(await callAs(sql, VIEWER, "apply_re_application_parent", id)).toMatchObject({ ok: false, refused: "not_permitted" })
      expect(await callAs(sql, "anon", "apply_re_application_parent", id)).toMatchObject({ ok: false })
      expect((await lead(sql, student)).guardian_contact_id).toBeNull()

      expect(await callAs(sql, EDITOR, "apply_re_application_parent", id)).toMatchObject({ ok: true, data: { family_match: false } })
      expect(await lead(sql, student)).toMatchObject({
        full_name: "MZAZI WA MAJARIBIO",
        relationship: "Mother",
        phone: await stored(sql, sentPhone),
        whatsapp: await stored(sql, sentWhatsapp),
        pending: null,
      })
      // Once: the student has a parent now.
      expect(await callAs(sql, EDITOR, "apply_re_application_parent", id)).toMatchObject({ ok: false, refused: "has_parent" })
      expect(await callAs(sql, EDITOR, "re_application_not_this_child", id)).toMatchObject({ ok: false, refused: "has_parent" })
    })
  })

  test("a number a Family on file holds waits on that Family for staff to confirm", async () => {
    await inRolledBackTransaction(async (sql) => {
      const familyPhone = phone()
      const [family] = await send(sql, [form(`KAKA ${tag()} WA FAMILIA`, "STD 3", { phone: familyPhone })])
      const familyContact = (await lead(sql, family.lead_id)).guardian_contact_id

      const name = `DADA ${tag()} WA FAMILIA`
      const student = await addCurrentStudent(sql, YEAR, "STD 6", { name })
      const [outcome] = await send(sql, [form(name, "STD 6", { phone: familyPhone })])
      expect(outcome).toMatchObject({ result: "re_applied", lead_id: student })

      expect(await callAs(sql, EDITOR, "apply_re_application_parent", outcome.re_application_id!)).toMatchObject({ ok: true, data: { family_match: true } })
      expect((await lead(sql, student)).pending).toBe(familyContact)
    })
  })
})

describe("Not this child", () => {
  test("makes the application the form would have made, marks the re-application reviewed, and is used once", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `BAHATI ${tag()} MUSSA`
      const student = await addCurrentStudent(sql, YEAR, "FORM 3", { name })
      const before = await lead(sql, student)
      const sentPhone = phone()
      const [outcome] = await send(sql, [form(name, "FORM 3", { phone: sentPhone, code: "SAM-403" })])
      const id = outcome.re_application_id!

      expect(await callAs(sql, VIEWER, "re_application_not_this_child", id)).toMatchObject({ ok: false, refused: "not_permitted" })
      expect(await callAs(sql, "anon", "re_application_not_this_child", id)).toMatchObject({ ok: false })

      const made = await callAs<{ lead_id: string; admission_number: string }>(sql, EDITOR, "re_application_not_this_child", id)
      expect(made.ok).toBe(true)
      if (!made.ok) return
      expect(made.data.lead_id).not.toBe(student)

      expect(await lead(sql, made.data.lead_id)).toMatchObject({
        admission_number: made.data.admission_number,
        student_name: name,
        class_name: "FORM 3",
        enrollment_year: YEAR,
        day_or_boarding: "Boarding",
        status: "Applied",
        gender: "Girl",
        current_student: false,
        full_name: "MZAZI WA MAJARIBIO",
        relationship: "Mother",
        phone: await stored(sql, sentPhone),
        referral_code: "SAM-403",
        referral_notice_version: "form_v2",
      })
      // The current student is as they were.
      expect(await lead(sql, student)).toEqual(before)

      expect(await reApplication(sql, id)).toMatchObject({
        lead_id: student,
        reviewed_by: EDITOR.id,
        not_this_child_by: EDITOR.id,
        not_this_child_lead_id: made.data.lead_id,
      })

      // The new application is the staff member's, in the record's history.
      const history = await sql.query<{ actor_kind: string; actor_staff_id: string | null }>(
        "select actor_kind, actor_staff_id from public.audit_log where table_name = 'leads' and row_id = $1 and action = 'insert'",
        [made.data.lead_id],
      )
      expect(history.rows).toEqual([{ actor_kind: "staff", actor_staff_id: EDITOR.id }])

      expect(await callAs(sql, EDITOR, "re_application_not_this_child", id)).toMatchObject({ ok: false, refused: "already_used" })
      expect(await callAs(sql, EDITOR, "apply_re_application_parent", id)).toMatchObject({ ok: false, refused: "not_this_child" })
    })
  })

  test("joins the contact a child before it on the same form made", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `NEEMA ${tag()} JUMA`
      await addCurrentStudent(sql, YEAR, "STD 4", { name })
      const sentPhone = phone()
      const [first, second] = await send(sql, [form(`MDOGO ${tag()} JUMA`, "STD 1", { phone: sentPhone }), form(name, "STD 4", { phone: sentPhone })])
      expect(first.result).toBe("created")
      expect(second.result).toBe("re_applied")

      const made = await callAs<{ lead_id: string }>(sql, EDITOR, "re_application_not_this_child", second.re_application_id!)
      expect(made.ok).toBe(true)
      if (!made.ok) return
      expect((await lead(sql, made.data.lead_id)).guardian_contact_id).toBe((await lead(sql, first.lead_id)).guardian_contact_id)
    })
  })

  test("is refused on a form matched by the parent's phone", async () => {
    await inRolledBackTransaction(async (sql) => {
      const sentPhone = phone()
      const name = `ZUBERI ${tag()} ALLY`
      await send(sql, [form(name, "STD 3", { phone: sentPhone })])
      const [again] = await send(sql, [form(name, "STD 3", { phone: sentPhone })])
      expect(again.result).toBe("re_applied")
      expect(await callAs(sql, EDITOR, "re_application_not_this_child", again.re_application_id!)).toMatchObject({
        ok: false,
        refused: "not_matched_by_name",
      })
    })
  })

  test("is refused as a duplicate when another application holds the child and the form's phone", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `RAMADHANI ${tag()} SAIDI`
      await addCurrentStudent(sql, YEAR, "FORM 4", { name })
      const sentPhone = phone()
      const [matched] = await send(sql, [form(name, "FORM 4", { phone: sentPhone })])
      // Staff created the same child for that phone since, at the front desk.
      await sql.query("select set_config('app.create_lead_path', 'not_this_child', true)")
      await actAsStaff(sql, EDITOR.id)
      const { rows } = await sql.query<{ r: { admission_number: string } }>(
        "select public.create_lead('admission_form', null, $1, $2) as r",
        [{ full_name: "MZAZI", relationship: "Father", phone: sentPhone }, { full_name: name, class_name: "FORM 1", enrollment_year: YEAR, day_or_boarding: "Day" }],
      )
      await asOwner(sql)
      await sql.query("select set_config('app.create_lead_path', '', true)")

      const refused = await callAs(sql, EDITOR, "re_application_not_this_child", matched.re_application_id!)
      expect(refused).toMatchObject({ ok: false, refused: "duplicate" })
      if (!refused.ok) expect(JSON.parse(refused.detail ?? "{}")).toEqual({ admission_number: rows[0].r.admission_number })
    })
  })

  test("the replay path is closed to a caller who sets nothing, and to staff without leads.edit", async () => {
    await inRolledBackTransaction(async (sql) => {
      const contact = { full_name: "MZAZI", relationship: "Mother", phone: phone() }
      const student = { full_name: `MGENI ${tag()}`, class_name: "STD 1", enrollment_year: YEAR, day_or_boarding: "Day" }
      for (const staff of [EDITOR, VIEWER]) {
        await actAsStaff(sql, staff.id)
        await sql.query("savepoint direct")
        await expect(sql.query("select public.create_lead('admission_form', null, $1, $2)", [contact, student])).rejects.toThrow("not_permitted")
        await sql.query("rollback to savepoint direct")
        await asOwner(sql)
      }
      await sql.query("select set_config('app.create_lead_path', 'not_this_child', true)")
      await actAsStaff(sql, VIEWER.id)
      await sql.query("savepoint replay")
      await expect(sql.query("select public.create_lead('admission_form', null, $1, $2)", [contact, student])).rejects.toThrow("not_permitted")
      await sql.query("rollback to savepoint replay")
      await asOwner(sql)
    })
  })

  test("the form's outcome becomes the new application, so Check-in finds it and a retry returns its number", async () => {
    await inRolledBackTransaction(async (sql) => {
      // The live form's name parts, built into the full name as the form builds it.
      const parts = { first_name: `Faraji${tag()}`, father_first: "Juma", father_middle: "Ali", father_last: "Mussa", last_name_from: "father_last" }
      const built = await sql.query<{ name: string; father: string }>(
        "select n.student_name as name, n.father_full_name as father from public.registration_name($1, null) n",
        [parts],
      )
      const { name, father } = built.rows[0]
      await addCurrentStudent(sql, YEAR, "STD 6", { name })
      const key = randomUUID()
      const sentPhone = phone()
      const child = (student: Record<string, unknown>): Sent => ({
        contact: { full_name: "MZAZI WA MAJARIBIO", relationship: "Mother", phone: sentPhone },
        student: { class_name: "STD 6", enrollment_year: YEAR, day_or_boarding: "Day", ...student },
      })
      const form = [child(parts), child({ full_name: `MDOGO ${tag()} MUSSA`, class_name: "STD 1" })]
      const [matched, sibling] = await send(sql, form, key)
      expect(matched.result).toBe("re_applied")

      const made = await callAs<{ lead_id: string; admission_number: string }>(sql, EDITOR, "re_application_not_this_child", matched.re_application_id!)
      if (!made.ok) throw new Error(made.refused)
      // Built from the parts again, father's name as entered.
      const fathers = await sql.query("select 1 from public.leads where id = $1 and student_name = $2 and father_full_name = $3 and father_full_name_source = 'entered'", [
        made.data.lead_id,
        name,
        father,
      ])
      expect(fathers.rowCount).toBe(1)

      const stored = await sql.query<{ outcomes: Record<string, Outcome>; contact_id: string }>(
        "select outcomes, contact_id from public.admission_submissions where submission_key = $1",
        [key],
      )
      expect(stored.rows[0].outcomes["0"]).toMatchObject({ result: "created", lead_id: made.data.lead_id, admission_number: made.data.admission_number })
      expect(stored.rows[0].contact_id).toBe((await lead(sql, sibling.lead_id)).guardian_contact_id)

      // Check-in lists it beside its sibling from the form.
      await actAsStaff(sql, EDITOR.id)
      const waiting = await sql.query<{ lead_id: string }>("select w.lead_id from public.check_in_waiting() w where w.lead_id = any($1)", [
        [made.data.lead_id, sibling.lead_id],
      ])
      await asOwner(sql)
      expect(waiting.rows.map((r) => r.lead_id).sort()).toEqual([made.data.lead_id, sibling.lead_id].sort())

      // The same form sent again gives the new application's number.
      const [again] = await send(sql, form, key)
      expect(again).toMatchObject({ result: "created", lead_id: made.data.lead_id, admission_number: made.data.admission_number })
    })
  })

  test("after staff confirmed the form's Family match, the new application waits on that Family too", async () => {
    await inRolledBackTransaction(async (sql) => {
      const familyPhone = phone()
      const [family] = await send(sql, [form(`KAKA ${tag()} WA ZAMANI`, "STD 3", { phone: familyPhone })])
      const familyContact = (await lead(sql, family.lead_id)).guardian_contact_id

      const name = `DADA ${tag()} WA ZAMANI`
      await addCurrentStudent(sql, YEAR, "STD 5", { name })
      const [sibling, matched] = await send(sql, [form(`MDOGO ${tag()} WA ZAMANI`, "STD 1", { phone: familyPhone }), form(name, "STD 5", { phone: familyPhone })])
      const formContact = (await lead(sql, sibling.lead_id)).guardian_contact_id
      expect((await lead(sql, sibling.lead_id)).pending).toBe(familyContact)

      // Staff confirm the match: the sibling moves to the Family's contact.
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.leads set guardian_contact_id = $2 where id = $1", [sibling.lead_id, familyContact])
      await sql.query("update public.guardian_contacts set pending_family_match_id = null where id = $1", [formContact])

      const made = await callAs<{ lead_id: string }>(sql, EDITOR, "re_application_not_this_child", matched.re_application_id!)
      if (!made.ok) throw new Error(made.refused)
      const after = await lead(sql, made.data.lead_id)
      expect(after.guardian_contact_id).not.toBe(formContact)
      expect(after.pending).toBe(familyContact)
    })
  })

  test("Apply is refused on a student who left the school; Not this child still works", async () => {
    await inRolledBackTransaction(async (sql) => {
      const name = `MSAFIRI ${tag()} OMARI`
      const student = await addCurrentStudent(sql, YEAR, "FORM 1", { name })
      const [matched] = await send(sql, [form(name, "FORM 1")])
      await actAsStaff(sql, HEAD.id)
      await sql.query("select public.remove_current_student($1)", [student])
      await asOwner(sql)
      expect(await callAs(sql, EDITOR, "apply_re_application_parent", matched.re_application_id!)).toMatchObject({ ok: false, refused: "lead_closed" })
      expect(await callAs(sql, EDITOR, "re_application_not_this_child", matched.re_application_id!)).toMatchObject({ ok: true })
    })
  })
})
