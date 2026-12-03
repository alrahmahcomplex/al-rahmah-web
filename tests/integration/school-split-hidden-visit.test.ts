import { randomInt, randomUUID } from "node:crypto"

import { expect, test } from "vitest"

import { completeAdmissionVisit, type CheckInStudent } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, signedIn } from "../support/db"

// Check-in of an Admission form child whose sister is in the other school
// (school split part 6c, #621), as the desk sends it. The sister was
// registered at the desk earlier, so she holds her own sibling choice and
// the form put the two in no legacy group.

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
const mobile = () => `+2557${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

async function family() {
  const contactId = randomUUID()
  const [sister, brother] = [randomUUID(), randomUUID()]
  const last = `Z${letters(6)}`
  const phone = mobile()
  const today = await asSystem(async (sql) => {
    const { rows } = await sql.query<{ year: number; today: string }>(
      "select min(enrollment_year)::int as year, public.tanzania_today()::text as today from public.fee_schedules where enrollment_year >= extract(year from public.tanzania_today())::int",
    )
    await sql.query("insert into public.guardian_contacts (id, full_name, phone, origin) values ($1, $2, $3, 'admission_form')", [
      contactId,
      `MWANAIDI SALIM ${last}`,
      phone,
    ])
    const lead = (id: string, name: string, className: string, status: string) =>
      sql.query(
        `insert into public.leads (id, admission_number, student_name, father_full_name, father_full_name_source, gender, class_name,
                                   enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, visit_date)
         select $1, free.number, $2, $3, 'entered', 'Girl', $4, $5, 'Day', $6::public.lead_status, $7, 'Mother',
                case when $6::public.lead_status = 'Visited' then public.tanzania_today() end
         from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
               where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0'))
               order by random() limit 1) free`,
        [id, name, `JUMA SALIM ${last}`, className, rows[0].year, status, contactId],
      )
    await lead(sister, `AMINA JUMA ${last}`, "FORM 2", "Visited")
    // Registered at the desk: her own choice, in no group.
    await sql.query(
      "insert into public.sibling_group_members (lead_id, group_id, legacy, cause, sibling_choice_made) values ($1, null, false, 'registration', true)",
      [sister],
    )
    await lead(brother, `HAMISI JUMA ${last}`, "KG 1", "Applied")
    await sql.query(
      `insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes)
       select $1, repeat('a', 64), 1, $2, jsonb_build_object('0', jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number))
       from public.leads l where l.id = $3`,
      [randomUUID(), contactId, brother],
    )
    return rows[0].today
  })
  const student: CheckInStudent = {
    leadId: brother,
    firstName: "HAMISI",
    fatherFirst: "JUMA",
    fatherMiddle: "SALIM",
    fatherLast: last,
    lastNameFrom: "father_last",
    gender: "Boy",
    custodian: { person: 1, relationship: "Mother" },
    broughtBy: { name: `MWANAIDI SALIM ${last}`, phone, relationship: "Mother" },
  }
  return { contactId, sister, brother, last, phone, today, student }
}

const PRIMARY_DESK = ["leads.view", "leads.edit", "visits.record", "payments.view", "school.primary"]

test("checking in a form child asks about his sister in the other school by name and class, and Yes links them", async () => {
  const f = await family()
  const desk = await signedIn(await createThrowawayStaff(PRIMARY_DESK))
  const people = [{ contactId: f.contactId, alsoCheckPhones: [f.phone] }]

  const asked = await completeAdmissionVisit(desk, { visitDate: f.today, people, students: [f.student] })
  expect(asked).toEqual({
    ok: true,
    data: {
      kind: "questions",
      questions: [{ kind: "same-father", student: 1, otherLeadId: f.sister, otherHidden: { studentName: `AMINA JUMA ${f.last}`, className: "FORM 2" } }],
    },
  })

  const yes = await completeAdmissionVisit(desk, { visitDate: f.today, people, students: [{ ...f.student, siblingOf: { leadId: f.sister } }] })
  if (!yes.ok || yes.data.kind !== "completed") throw new Error(`the visit was not recorded: ${JSON.stringify(yes)}`)
  expect(yes.data.students[0].sibling).toMatchObject({ basis: "matched" })
  const groups = await asSystem((sql) =>
    sql.query<{ group_id: string }>("select group_id from public.sibling_group_members where lead_id = any ($1::uuid[])", [[f.sister, f.brother]]),
  )
  expect(new Set(groups.rows.map((r) => r.group_id))).toEqual(new Set([yes.data.students[0].sibling!.groupId]))
})

test("a sister moved to another custodian after the question can't be named: the save is refused and nothing is linked", async () => {
  const f = await family()
  const desk = await signedIn(await createThrowawayStaff(PRIMARY_DESK))
  const people = [{ contactId: f.contactId, alsoCheckPhones: [f.phone] }]

  const asked = await completeAdmissionVisit(desk, { visitDate: f.today, people, students: [f.student] })
  expect(asked.ok && asked.data.kind).toBe("questions")

  // Another custodian takes her between the question and the save.
  await asSystem(async (sql) => {
    const other = randomUUID()
    await sql.query("insert into public.guardian_contacts (id, full_name, phone, origin) values ($1, $2, $3, 'front_desk')", [other, `ZAINABU ALI ${f.last}`, mobile()])
    await sql.query("update public.leads set guardian_contact_id = $1 where id = $2", [other, f.sister])
  })

  const yes = await completeAdmissionVisit(desk, { visitDate: f.today, people, students: [{ ...f.student, siblingOf: { leadId: f.sister } }] })
  expect(yes).toMatchObject({ ok: false, error: "no_access", school: "secondary" })
  const after = await asSystem((sql) =>
    sql.query<{ status: string; group_id: string | null }>(
      "select l.status, m.group_id from public.leads l left join public.sibling_group_members m on m.lead_id = l.id where l.id = $1",
      [f.brother],
    ),
  )
  expect(after.rows[0]).toMatchObject({ status: "Applied", group_id: null })
})
