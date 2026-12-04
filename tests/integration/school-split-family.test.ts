import { Client } from "pg"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

import { createThrowawayStaff } from "../support/db"
import { SUPER_ADMIN } from "../support/fixtures"
import { CANARY, CANARY_SETUP } from "./api-surface"

// School split, part 3a (#617, ADR 0011): family reads about a student the
// caller may see show a brother or sister in the other school as
// {lead_id, student_name, class_name, hidden} and nothing else. The canary
// (FORM 2) is the hidden sister; her brother (STD 3), on the same contact,
// is the student the staff member asks about. A staff member holding every
// permission except the secondary school asks; the Super Admin's answer to
// the same call shows the call reached the canary.

// family_hidden_children adds `unconfirmed` (#514): whether the child is on
// the family's contact or on a contact the Admission form matched to it,
// about the family's link, not about the child.
const HIDDEN_KEYS = ["class_name,hidden,lead_id,student_name", "class_name,hidden,lead_id,student_name,unconfirmed"]
// The canary's own father, so a leak of her father's name shows.
const CANARY_FATHER = "HAMISI JUMA ZZBABA"
const GROUP = `${CANARY.idPrefix}000000000c02`
const FORM = "b5b50000-0000-4000-8000-000000000d02"
const NEW_CHILD = "b5b50000-0000-4000-8000-000000000d03"
const REQUEST = "b5b50000-0000-4000-8000-000000000c08"

let sql: Client
let primaryOnly: string
// A role that sees no school (#622): told No access.
let noSchool: string

beforeAll(async () => {
  sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  const { rows } = await sql.query<{ name: string }>(
    "select name from public.permissions where name not in ('school.secondary', 'audit.view') order by position",
  )
  const staff = await createThrowawayStaff(rows.map((row) => row.name))
  const member = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [staff.id])
  primaryOnly = member.rows[0].user_id
  const payer = await createThrowawayStaff(["payments.view"], { noSchool: true })
  const payerUser = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [payer.id])
  noSchool = payerUser.rows[0].user_id
})

afterAll(async () => {
  await sql?.end()
})

type Answer = { ok: unknown } | { refused: string }

// The canary made, then `setup` as the system, in a transaction rolled back.
async function withFamily<T>(setup: string[], work: (number: string, call: (userId: string, query: string) => Promise<Answer>) => Promise<T>) {
  await sql.query("begin")
  try {
    await sql.query("select public.set_audit_actor('system')")
    await sql.query(CANARY_SETUP)
    await sql.query("update public.leads set father_full_name = $1 where id = $2", [CANARY_FATHER, CANARY.leadId])
    for (const statement of setup) await sql.query(statement)
    const { rows } = await sql.query("select admission_number from public.leads where id = $1", [CANARY.leadId])
    // One call as `userId`, undone afterwards.
    const call = async (userId: string, query: string): Promise<Answer> => {
      await sql.query("savepoint call")
      try {
        await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })])
        await sql.query("set local role authenticated")
        const answer = await sql.query({ text: query, rowMode: "array" })
        return { ok: answer.rows[0]?.[0] ?? null }
      } catch (error) {
        const { message, detail } = error as Error & { detail?: string }
        return { refused: detail ? `${message} (${detail})` : message }
      } finally {
        await sql.query("rollback to savepoint call")
      }
    }
    return await work(rows[0].admission_number, call)
  } finally {
    await sql.query("rollback")
  }
}

// What the answer gives away about the canary beyond name, class and id:
// an object about her (her lead_id) with anything else, her Admission
// Number or her father's name anywhere.
function leaks(answer: Answer, number: string): string[] {
  if ("refused" in answer) return [`refused: ${answer.refused}`]
  const found: string[] = []
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${path}[${i}]`))
    else if (value && typeof value === "object") {
      const object = value as Record<string, unknown>
      if (object.lead_id === CANARY.leadId) {
        const keys = Object.keys(object).sort().join()
        if (!HIDDEN_KEYS.includes(keys) || object.hidden !== true) found.push(`${path}: ${keys}`)
        return
      }
      for (const [key, item] of Object.entries(object)) walk(item, `${path}.${key}`)
    }
  }
  walk(answer.ok, "")
  const text = JSON.stringify(answer.ok)
  if (text.includes(number)) found.push("her Admission Number")
  if (text.toUpperCase().includes("ZZBABA")) found.push("her father's name")
  return found
}

// The canary as a hidden member, somewhere in the answer.
function hidesCanary(answer: Answer): boolean {
  if (!("ok" in answer)) return false
  const text = JSON.stringify(answer.ok)
  return text.includes(`"lead_id":"${CANARY.leadId}"`) && text.includes('"hidden":true')
}

// Anything of the canary's at all: her ids, name or number.
function mentions(answer: Answer, number: string): boolean {
  const text = JSON.stringify(answer)
  return text.includes(CANARY.idPrefix) || text.toUpperCase().includes(CANARY.nameToken) || text.includes(number)
}

// The brother joins the canary's sibling group, and both are children of
// one Admission form.
const IN_GROUP = [
  `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
   values ('${CANARY.siblingId}', '${GROUP}', false, 'request_needed', 'sibling_link', now())
   on conflict (lead_id) do update set group_id = excluded.group_id`,
  `insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes)
   select '${FORM}', repeat('b', 64), 2, '${CANARY.contactId}', jsonb_object_agg(x.position - 1, jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number))
   from unnest(array['${CANARY.siblingId}', '${CANARY.leadId}']::uuid[]) with ordinality as x (id, position)
   join public.leads l on l.id = x.id`,
]

// The brother, a boarder, pays more than his sister (3,000,000 against
// 2,800,000 in 2027), so he is the group's full payer. `brotherBasis` is
// how he joined; the canary joined matched and gets the 10%.
const BROTHER_PAYS = (brotherBasis: string) => [
  `update public.leads set day_or_boarding = 'Boarding' where id = '${CANARY.siblingId}'`,
  `update public.sibling_group_members set basis = 'matched', sibling_of_lead_id = '${CANARY.siblingId}' where lead_id = '${CANARY.leadId}'`,
  `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
   values ('${CANARY.siblingId}', '${GROUP}', false, '${brotherBasis}', 'sibling_link', now() - interval '1 day')
   on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, joined_at = excluded.joined_at`,
  `select public.recompute_lead_fee('${CANARY.siblingId}', 'sibling')`,
  `select public.recompute_sibling_group('${GROUP}', 'sibling')`,
]

describe("family reads about the brother show his sister in the other school as name, class and id", () => {
  test("the group explanation, the family and the Admission form family", async () => {
    const seen = await withFamily(IN_GROUP, async (number, call) => {
      const reads = {
        explain_sibling_group: `select public.explain_sibling_group('${CANARY.siblingId}')`,
        lead_family: `select public.lead_family('${CANARY.siblingId}')`,
        admission_form_family: `select public.admission_form_family('${CANARY.siblingId}')`,
      }
      const out: Record<string, { leaks: string[]; hidden: boolean; adminSees: boolean }> = {}
      for (const [name, query] of Object.entries(reads)) {
        const staff = await call(primaryOnly, query)
        const admin = await call(SUPER_ADMIN.userId, query)
        out[name] = {
          leaks: leaks(staff, number),
          hidden: hidesCanary(staff),
          adminSees: "ok" in admin && JSON.stringify(admin.ok).includes(number),
        }
      }
      return out
    })
    expect(seen).toEqual({
      explain_sibling_group: { leaks: [], hidden: true, adminSees: false },
      lead_family: { leaks: [], hidden: true, adminSees: true },
      admission_form_family: { leaks: [], hidden: true, adminSees: true },
    })
  })

  // A new father's name takes the brother, the full payer, out of the
  // group's count: she becomes the full payer and loses her 10%.
  test("the father's-name preview leaves her fee change out", async () => {
    const seen = await withFamily(BROTHER_PAYS("matched"), async (number, call) => {
      const query = `select public.preview_father_name_change('${CANARY.siblingId}', 'ALLY JUMA KANARI')`
      const staff = await call(primaryOnly, query)
      const admin = await call(SUPER_ADMIN.userId, query)
      return {
        leaks: leaks(staff, number),
        staffNamesHer: JSON.stringify(staff).includes(CANARY.leadId),
        adminReachesHer: "ok" in admin && JSON.stringify(admin.ok).includes(CANARY.leadId),
      }
    })
    expect(seen).toEqual({ leaks: [], staffNamesHer: false, adminReachesHer: true })
  })

  // Q2: the hidden member is left out of the preview's rows, with no
  // warning, and the save still changes her fee by the group rule.
  test("a Sibling fee edit leaves her out of its rows, and still changes her fee", async () => {
    // His manual 10% makes her the full payer: she loses her 10%.
    const seen = await withFamily(BROTHER_PAYS("matched"), async (number, call) => {
      const fees = async () => {
        const { rows } = await sql.query("select public.sibling_fee_edit_fees(array[$1::uuid]) -> $2::text as fees", [CANARY.leadId, CANARY.leadId])
        return rows[0].fees
      }
      let value: string | undefined
      let adminAfter: unknown
      for (const v of ["full", "ten", "automatic"]) {
        const admin = await call(SUPER_ADMIN.userId, `select public.preview_sibling_fee_edit('${CANARY.siblingId}', '${v}')`)
        const change = "ok" in admin ? (admin.ok as { changes: { lead_id: string; after: unknown }[] }).changes.find((c) => c.lead_id === CANARY.leadId) : undefined
        if (change) {
          value = v
          adminAfter = change.after
          break
        }
      }
      if (!value) return { value: "no edit on the brother changes the canary's fee" }
      const preview = await call(primaryOnly, `select public.preview_sibling_fee_edit('${CANARY.siblingId}', '${value}')`)
      const before = await fees()
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly, role: "authenticated" })])
      await sql.query("set local role authenticated")
      const { rows } = await sql.query("select public.edit_sibling_fee($1, $2, 'data_entry_correction', null, gen_random_uuid()) as saved", [
        CANARY.siblingId,
        value,
      ])
      await sql.query("reset role")
      const after = await fees()
      return {
        previewLeaks: leaks(preview, number),
        previewMentions: mentions(preview, number),
        saveLeaks: leaks({ ok: rows[0].saved }, number),
        saveMentions: mentions({ ok: rows[0].saved }, number),
        feeMoved: JSON.stringify(after) !== JSON.stringify(before),
        asPreviewed: JSON.stringify(after) === JSON.stringify(adminAfter),
      }
    })
    expect(seen).toEqual({ previewLeaks: [], previewMentions: false, saveLeaks: [], saveMentions: false, feeMoved: true, asPreviewed: true })
  })

  test("a Sibling request naming her, and what granting it would do", async () => {
    // Granting him the place in her group makes him the full payer, and
    // gives her the 10%.
    const setup = [
      ...BROTHER_PAYS("request_needed"),
      `insert into public.discount_requests (id, lead_id, kind, note, requested_by, state, group_id, sibling_of_lead_id)
       values ('${REQUEST}', '${CANARY.siblingId}', 'sibling', 'Sister in FORM 2', 'a1a1a1a1-0000-4000-8000-000000000001', 'pending', '${GROUP}', '${CANARY.leadId}')`,
    ]
    const seen = await withFamily(setup, async (number, call) => {
      const requests = await call(primaryOnly, `select public.lead_sibling_requests('${CANARY.siblingId}')`)
      const grant = await call(primaryOnly, `select public.preview_sibling_grant('${REQUEST}')`)
      const adminGrant = await call(SUPER_ADMIN.userId, `select public.preview_sibling_grant('${REQUEST}')`)
      const text = JSON.stringify(requests)
      return {
        requestLeaks: leaks(requests, number),
        // Her name stays; her father's name goes.
        requestNamesHer: text.toUpperCase().includes(CANARY.nameToken),
        grantLeaks: leaks(grant, number),
        adminGrantReachesHer: "ok" in adminGrant && JSON.stringify(adminGrant.ok).includes(`"lead_id":"${CANARY.leadId}"`),
      }
    })
    expect(seen).toEqual({ requestLeaks: [], requestNamesHer: true, grantLeaks: [], adminGrantReachesHer: true })
  })

  // Q5 (part 6c, #621): registration and check-in ask whether a new child
  // with exactly her father's name is her sibling, naming her by name and
  // class only, when no child the caller sees has that name. A yes links
  // them; no other child in her school may be named. A close name on her is
  // never asked about.
  const NEW_CHILD_ROW = [
    `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship)
     select '${NEW_CHILD}', free.number, 'NEEMA ZZBABA', 'KG 1', extract(year from public.tanzania_today())::int + 1, 'Day', 'Applied', '${CANARY.contactId}', 'Mother'
     from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
           where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`,
    `insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes)
     select '${FORM}', repeat('b', 64), 1, '${CANARY.contactId}', jsonb_build_object('0', jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number))
     from public.leads l where l.id = '${NEW_CHILD}'`,
  ]
  const [fatherFirst, fatherMiddle, fatherLast] = ["Hamisi", "Juma", "Zzbaba"]
  const visit = (siblingOf = "", last = fatherLast) => `select public.complete_admission_visit(current_date, '[{"contact_id": "${CANARY.contactId}"}]'::jsonb, jsonb_build_array(jsonb_build_object(
    'lead_id', '${NEW_CHILD}', 'first_name', 'Neema', 'father_first', '${fatherFirst}', 'father_middle', '${fatherMiddle}', 'father_last', '${last}',
    'previous_school', jsonb_build_object('not_known', true),
    'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')${siblingOf})))`
  const register = (siblingOf = "", last = fatherLast) => `select public.register_students(current_date, '[{"contact_id": "${CANARY.contactId}"}]'::jsonb, jsonb_build_array(jsonb_build_object(
    'first_name', 'Rehema', 'father_first', '${fatherFirst}', 'father_middle', '${fatherMiddle}', 'father_last', '${last}',
    'class_name', 'KG 1', 'enrollment_year', extract(year from public.tanzania_today())::int + 1, 'day_or_boarding', 'Day',
    'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')${siblingOf})))`
  const siblingOf = (leadId: string) => `, 'sibling_of', jsonb_build_object('lead_id', '${leadId}'::uuid)`
  const askedAboutHer = {
    result: "questions",
    questions: [
      {
        student: 1,
        question: "same_father",
        other_lead_id: CANARY.leadId,
        other_student_name: expect.stringContaining(CANARY.nameToken),
        other_class_name: "FORM 2",
        other_hidden: true,
      },
    ],
  }

  test("check-in and registration ask about her by name and class only, and a yes links the new child to her", async () => {
    const seen = await withFamily(NEW_CHILD_ROW, async (number, call) => {
      const visitAsked = await call(primaryOnly, visit())
      // She waits on a Sibling request, so the yes carries a note, as for any sibling.
      const yes = `${siblingOf(CANARY.leadId)}, 'request_note', 'Sister in FORM 2'`
      const visitYes = await call(primaryOnly, visit(yes))
      const registerAsked = await call(primaryOnly, register())
      const registerYes = await call(primaryOnly, register(yes))
      const group = (answer: Answer) =>
        "ok" in answer ? ((answer.ok as { students?: { sibling: { group_id: string } | null }[] }).students?.[0].sibling?.group_id ?? answer.ok) : answer.refused
      return {
        visitAsked: "ok" in visitAsked ? visitAsked.ok : visitAsked,
        visitAskedLeaks: leaks(visitAsked, number),
        visitYesGroup: group(visitYes),
        visitYesLeaks: leaks(visitYes, number),
        registerAsked: "ok" in registerAsked ? registerAsked.ok : registerAsked,
        registerAskedLeaks: leaks(registerAsked, number),
        registerYesGroup: group(registerYes),
        registerYesLeaks: leaks(registerYes, number),
      }
    })
    expect(seen).toEqual({
      visitAsked: askedAboutHer,
      visitAskedLeaks: [],
      visitYesGroup: GROUP,
      visitYesLeaks: [],
      registerAsked: askedAboutHer,
      registerAskedLeaks: [],
      registerYesGroup: GROUP,
      registerYesLeaks: [],
    })
  })

  test("a child the caller sees with the same father's name is asked about instead, and a close name on her asks nothing", async () => {
    const seen = await withFamily(NEW_CHILD_ROW, async (number, call) => {
      const close = await call(primaryOnly, visit("", "Zzbabo"))
      await sql.query("savepoint brother")
      await sql.query(`update public.leads set father_full_name = '${CANARY_FATHER}' where id = '${CANARY.siblingId}'`)
      const brother = await call(primaryOnly, visit())
      // With her brother offered, naming her is refused.
      const namedHer = await call(primaryOnly, visit(siblingOf(CANARY.leadId)))
      await sql.query("rollback to savepoint brother")
      return {
        closeSaved: "ok" in close && (close.ok as { result: string }).result === "completed",
        closeMentions: mentions(close, number),
        brother:
          "ok" in brother
            ? (brother.ok as { questions: Record<string, unknown>[] }).questions.map((q) => ({
                leadId: q.other_lead_id,
                hidden: q.other_hidden ?? false,
                numbered: typeof q.other_admission_number === "string",
              }))
            : brother,
        namedHer: "refused" in namedHer ? namedHer.refused : namedHer,
      }
    })
    expect(seen).toEqual({
      closeSaved: true,
      closeMentions: false,
      brother: [{ leadId: CANARY.siblingId, hidden: false, numbered: true }],
      namedHer: 'no_access ({"school": "secondary"})',
    })
  })

  test("another child in her school, not the one offered, can't be named", async () => {
    const OTHER_HIDDEN = "b5b50000-0000-4000-8000-000000000d04"
    const setup = [
      ...NEW_CHILD_ROW,
      `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, father_full_name, father_full_name_source)
       select '${OTHER_HIDDEN}', free.number, 'ZUBERI ZZOTHER', 'FORM 1', 2027, 'Day', 'Applied', '${CANARY.contactId}', 'Mother', 'SALUM ALI ZZOTHER', 'entered'
       from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
             where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`,
    ]
    const seen = await withFamily(setup, async (_number, call) => {
      const visitOther = await call(primaryOnly, visit(siblingOf(OTHER_HIDDEN)))
      const registerOther = await call(primaryOnly, register(siblingOf(OTHER_HIDDEN)))
      return { visitOther, registerOther }
    })
    expect(seen).toEqual({
      visitOther: { refused: 'no_access ({"school": "secondary"})' },
      registerOther: { refused: 'no_access ({"school": "secondary"})' },
    })
  })

  test("a student the caller sees may be linked to her, and ask for the Sibling 10% naming her", async () => {
    const OTHER_CONTACT = "c0c00616-0000-4000-8000-000000000b01"
    const OTHER_LEAD = "b5b50000-0000-4000-8000-000000000b02"
    const OTHER_GROUP = "b5b50000-0000-4000-8000-000000000b03"
    const other = (father: string) => [
      `insert into public.guardian_contacts (id, full_name, phone, origin) values ('${OTHER_CONTACT}', 'ZAINABU KANARI', '+255799616077', 'front_desk')`,
      `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, father_full_name, father_full_name_source)
       select '${OTHER_LEAD}', free.number, 'NURU KANARI', 'KG 1', 2027, 'Day', 'Applied', '${OTHER_CONTACT}', 'Mother', '${father}', 'entered'
       from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
             where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`,
    ]
    const link = `select public.link_sibling('${OTHER_LEAD}', '${CANARY.leadId}')`

    // She counts in her group by her father's name, the same as the new
    // child's: linked, and counting.
    const counting = `update public.sibling_group_members set basis = 'matched' where lead_id = '${CANARY.leadId}'`
    const same = await withFamily([...other(CANARY_FATHER), counting], async (number, call) => {
      const staff = await call(primaryOnly, link)
      return { staff: "ok" in staff ? staff.ok : staff, leaks: leaks(staff, number) }
    })
    expect(same).toMatchObject({ staff: { result: "linked", basis: "matched" }, leaks: [] })

    // With no father's name of hers on file the link would ask for it: refused, as before.
    const unnamed = await withFamily(
      [
        ...other(CANARY_FATHER),
        `update public.sibling_group_members set group_id = null, joined_at = null, basis = null, sibling_of_lead_id = null where lead_id = '${CANARY.leadId}'`,
        `update public.leads set father_full_name = null, father_full_name_source = null where id = '${CANARY.leadId}'`,
      ],
      async (_number, call) => ({ staff: await call(primaryOnly, link), admin: await call(SUPER_ADMIN.userId, link) }),
    )
    expect(unnamed.staff).toEqual({ refused: 'no_access ({"school": "secondary"})' })
    expect(unnamed.admin).toMatchObject({ ok: { result: "sibling_father_name_needed" } })

    // The brother, counting in a group of his own with the new child, asks
    // for the Sibling 10% naming her: her group counts by its own names.
    const ownGroup = (canaryFather: string) => [
      ...other("HAMISI JUMA KANARI"),
      `update public.leads set father_full_name = '${canaryFather}' where id = '${CANARY.leadId}'`,
      `update public.sibling_group_members set basis = 'matched' where lead_id = '${CANARY.leadId}'`,
      `insert into public.sibling_groups (id, cause) values ('${OTHER_GROUP}', 'sibling_link')`,
      `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
       values ('${CANARY.siblingId}', '${OTHER_GROUP}', false, 'matched', 'sibling_link', now()), ('${OTHER_LEAD}', '${OTHER_GROUP}', false, 'matched', 'sibling_link', now())
       on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis`,
    ]
    const ask = `select public.request_sibling_discount('${CANARY.siblingId}', 'Their sister is in FORM 2', gen_random_uuid(), '${CANARY.leadId}')`
    const request = await withFamily(ownGroup(CANARY_FATHER), async (number, call) => {
      const answer = await call(primaryOnly, ask)
      // The request again, kept, to read what it names.
      await sql.query("savepoint kept")
      try {
        await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly, role: "authenticated" })])
        await sql.query("set local role authenticated")
        const made = await sql.query<{ id: string }>(`${ask} as id`)
        await sql.query("reset role")
        const { rows } = await sql.query<{ sibling_of_lead_id: string }>("select sibling_of_lead_id from public.discount_requests where id = $1", [made.rows[0].id])
        return { saved: "ok" in answer, leaks: leaks(answer, number), names: rows[0]?.sibling_of_lead_id }
      } finally {
        await sql.query("rollback to savepoint kept")
      }
    })
    expect(request).toEqual({ saved: true, leaks: [], names: CANARY.leadId })

    // His father's name the same as hers: no request is needed, and staff
    // hear exactly what the Super Admin hears.
    const sameNames = await withFamily(ownGroup("HAMISI JUMA KANARI"), async (_number, call) => ({
      staff: await call(primaryOnly, ask),
      admin: await call(SUPER_ADMIN.userId, ask),
    }))
    expect(sameNames.staff).toEqual({ refused: 'invalid ({"field": "sibling_of", "reason": "names_match"})' })
    expect(sameNames.admin).toEqual(sameNames.staff)
  })

  // Fallback review on 3d: a typing-mistake answer writes the spelling to
  // every member of the group with the replaced name, and a close name is
  // asked about only against a child the caller sees.
  test("linking never corrects or asks about her father's name", async () => {
    const OTHER_CONTACT = "c0c00616-0000-4000-8000-000000000b11"
    const NEW_CHILD = "b5b50000-0000-4000-8000-000000000b12"
    const SEEN_SISTER = "b5b50000-0000-4000-8000-000000000b13"
    const CLOSE = "HAMISI JUMA ZZBABAA"
    const lead = (id: string, name: string, className: string, father: string) =>
      `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, father_full_name, father_full_name_source)
       select '${id}', free.number, '${name}', '${className}', 2027, 'Day', 'Applied', '${OTHER_CONTACT}', 'Mother', '${father}', 'entered'
       from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
             where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`
    const setup = (withSeenSister: boolean) => [
      `insert into public.guardian_contacts (id, full_name, phone, origin) values ('${OTHER_CONTACT}', 'ZAINABU KANARI', '+255799616078', 'front_desk')`,
      lead(NEW_CHILD, "NURU KANARI", "KG 1", CLOSE),
      `update public.sibling_group_members set basis = 'matched' where lead_id = '${CANARY.leadId}'`,
      ...(withSeenSister
        ? [
            lead(SEEN_SISTER, "AMANI KANARI", "KG 2", CANARY_FATHER),
            `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
             values ('${SEEN_SISTER}', '${GROUP}', false, 'matched', 'sibling_link', now())
             on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at`,
          ]
        : []),
    ]
    // The new child's father's name and the seen sister's contain her
    // family's name, ZZBABA, and are theirs to see: only her id with more
    // than name and class, or her Admission Number, is a leak here.
    const structural = (answer: Answer, number: string) => leaks(answer, number).filter((found) => found !== "her father's name")

    // Her group holds a sister the caller sees, with the same father's name
    // as hers. The new child's is close: the question is about the sister,
    // and "a typing mistake in theirs" would correct her name too: refused.
    const typo = await withFamily(setup(true), async (number, call) => {
      const asked = await call(primaryOnly, `select public.link_sibling('${NEW_CHILD}', '${SEEN_SISTER}')`)
      const answer = `select public.link_sibling('${NEW_CHILD}', '${SEEN_SISTER}', null, null, 'typo', '${CLOSE}')`
      const staff = await call(primaryOnly, answer)
      const admin = await call(SUPER_ADMIN.userId, answer)
      return { asked, askedLeaks: structural(asked, number), staff, admin }
    })
    expect(typo.asked).toMatchObject({ ok: { result: "name_question", sibling_lead_id: SEEN_SISTER } })
    expect(typo.askedLeaks).toEqual([])
    expect(typo.staff).toEqual({ refused: 'no_access ({"school": "secondary"})' })
    expect(typo.admin).toMatchObject({ ok: { result: "linked", basis: "typo_confirmed" } })

    // Round 2: she is in the new child's group, with his father's name, and
    // the sister the caller sees is in a group of her own. Answering that
    // the mistake is in his name merges his group into the sister's and
    // corrects every member with his spelling: hers too. Refused.
    const OWN_GROUP = "b5b50000-0000-4000-8000-000000000b14"
    const merged = await withFamily(
      [
        ...setup(false),
        `update public.leads set father_full_name = '${CLOSE}' where id = '${CANARY.leadId}'`,
        `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
         values ('${NEW_CHILD}', '${GROUP}', false, 'matched', 'sibling_link', now())
         on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at`,
        lead(SEEN_SISTER, "AMANI KANARI", "KG 2", CANARY_FATHER),
        `insert into public.sibling_groups (id, cause) values ('${OWN_GROUP}', 'sibling_link')`,
        `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
         values ('${SEEN_SISTER}', '${OWN_GROUP}', false, 'matched', 'sibling_link', now())
         on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at`,
      ],
      async (_number, call) => {
        const answer = `select public.link_sibling('${NEW_CHILD}', '${SEEN_SISTER}', null, null, 'typo', '${CANARY_FATHER}')`
        return {
          asked: await call(primaryOnly, `select public.link_sibling('${NEW_CHILD}', '${SEEN_SISTER}')`),
          staff: await call(primaryOnly, answer),
          admin: await call(SUPER_ADMIN.userId, answer),
        }
      },
    )
    expect(merged.asked).toMatchObject({ ok: { result: "name_question", sibling_lead_id: SEEN_SISTER } })
    expect(merged.staff).toEqual({ refused: 'no_access ({"school": "secondary"})' })
    expect(merged.admin).toMatchObject({ ok: { result: "linked", basis: "typo_confirmed" } })

    // Her group holds no one else: linking to her asks nothing, and the new
    // child waits on a Sibling request. Her father's name differs from his
    // here, so the full check applies.
    const close = await withFamily(setup(false), async (number, call) => {
      const staff = await call(primaryOnly, `select public.link_sibling('${NEW_CHILD}', '${CANARY.leadId}')`)
      return { staff, leaks: leaks(staff, number) }
    })
    expect(close.staff).toMatchObject({ ok: { result: "linked", basis: "request_needed" } })
    expect(close.leaks).toEqual([])
  })

  // Linking a sibling, as registration and check-in do through
  // save_sibling_choice: the father's-name question never names her.
  test("linking a new child to the brother asks nothing about her, and the link needs a request", async () => {
    const OTHER_CONTACT = "c0c00616-0000-4000-8000-000000000b01"
    const OTHER_LEAD = "b5b50000-0000-4000-8000-000000000b02"
    // Both count in the group by their names; her father's name is one
    // letter from the new child's.
    const setup = [
      `update public.sibling_group_members set basis = 'matched' where lead_id = '${CANARY.leadId}'`,
      `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
       values ('${CANARY.siblingId}', '${GROUP}', false, 'matched', 'sibling_link', now())
       on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, joined_at = excluded.joined_at`,
      `insert into public.guardian_contacts (id, full_name, phone, origin) values ('${OTHER_CONTACT}', 'ZAINABU KANARI', '+255799616077', 'front_desk')`,
      `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, father_full_name, father_full_name_source)
       select '${OTHER_LEAD}', free.number, 'NURU ZZBABO', 'KG 1', 2027, 'Day', 'Applied', '${OTHER_CONTACT}', 'Mother', 'HAMISI JUMA ZZBABO', 'entered'
       from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
             where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`,
    ]
    const seen = await withFamily(setup, async (number, call) => {
      const link = `select public.link_sibling('${OTHER_LEAD}', '${CANARY.siblingId}')`
      const staff = await call(primaryOnly, link)
      const admin = await call(SUPER_ADMIN.userId, link)
      return {
        staff: "ok" in staff ? staff.ok : staff,
        staffFather: JSON.stringify(staff).includes("ZZBABA"),
        // Her id, name or number; the group's id (the fixture's prefix) is the brother's group too.
        staffMentions: [CANARY.leadId, CANARY.nameToken, number].some((text) => JSON.stringify(staff).toUpperCase().includes(text.toUpperCase())),
        admin: "ok" in admin ? (admin.ok as { result: string }).result : admin.refused,
        adminFather: JSON.stringify(admin).includes("ZZBABA"),
      }
    })
    expect(seen).toMatchObject({
      staff: { result: "linked", basis: "request_needed" },
      staffFather: false,
      staffMentions: false,
      admin: "name_question",
      adminFather: true,
    })
  })

  // family_hidden_children answers only a caller who sees a child of the family.
  test("the family's hidden children are nothing to a caller who sees none of its children", async () => {
    const seen = await withFamily([], async (_number, call) => {
      const query = `select public.family_hidden_children('${CANARY.contactId}')`
      const withBrother = await call(primaryOnly, query)
      await sql.query("update public.leads set class_name = 'FORM 1' where id = $1", [CANARY.siblingId])
      const without = await call(primaryOnly, query)
      return { withBrother: "ok" in withBrother ? (withBrother.ok as unknown[]).length : withBrother.refused, without: "ok" in without ? without.ok : without.refused }
    })
    expect(seen).toEqual({ withBrother: 1, without: [] })
  })

  // #514: the Family page from a record lists the custodian's own children.
  // A child of a contact the Admission form matched to the custodian, not
  // yet confirmed, comes back marked `unconfirmed`, so the page leaves it
  // out; one in the caller's own school never comes back here at all.
  test("the family's hidden children say which wait on an unconfirmed match", async () => {
    const WAITING_CONTACT = "c0c00616-0000-4000-8000-000000000514"
    const WAITING_FORM_ONE = "b5b50000-0000-4000-8000-000000000514"
    const WAITING_STD_ONE = "b5b50000-0000-4000-8000-000000000515"
    const newLead = (id: string, name: string, className: string) =>
      `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship)
       select '${id}', free.number, '${name}', '${className}', 2027, 'Day', 'Applied', '${WAITING_CONTACT}', 'Mother'
       from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
             where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`
    const seen = await withFamily(
      [
        `insert into public.guardian_contacts (id, full_name, phone, origin, pending_family_match_id) values ('${WAITING_CONTACT}', 'MWANAHAWA KANARI', '+255799616514', 'admission_form', '${CANARY.contactId}')`,
        newLead(WAITING_FORM_ONE, "ZUHURA KANARI HAMISI", "FORM 1"),
        newLead(WAITING_STD_ONE, "ASHA KANARI HAMISI", "STD 1"),
      ],
      async (_number, call) => {
        const answer = await call(primaryOnly, `select public.family_hidden_children('${CANARY.contactId}')`)
        const rows = "ok" in answer ? (answer.ok as { lead_id: string; unconfirmed: boolean }[]) : answer.refused
        // Made in one transaction, the rows share created_at, so their order says nothing here.
        return typeof rows === "string" ? rows : Object.fromEntries(rows.map((row) => [row.lead_id, row.unconfirmed]))
      },
    )
    expect(seen).toEqual({ [CANARY.leadId]: false, [WAITING_FORM_ONE]: true })
  })

  // Part 6a (#621): a page asked for one student shows it, No access with
  // the student's school, or not found.
  test("lead_access tells a student the caller sees, one in the other school and a missing one apart", async () => {
    const seen = await withFamily([], async (_number, call) => ({
      brother: await call(primaryOnly, `select public.lead_access('${CANARY.siblingId}')`),
      sister: await call(primaryOnly, `select public.lead_access('${CANARY.leadId}')`),
      missing: await call(primaryOnly, "select public.lead_access('00000000-0000-4000-8000-000000000000')"),
      admin: await call(SUPER_ADMIN.userId, `select public.lead_access('${CANARY.leadId}')`),
      herReApplication: await call(primaryOnly, `select public.re_application_access('${CANARY.idPrefix}000000000501')`),
      noReApplication: await call(primaryOnly, "select public.re_application_access('00000000-0000-4000-8000-000000000000')"),
      noSchool: await call(noSchool, `select public.lead_access('${CANARY.siblingId}')`),
      reApplicationNoSchool: await call(noSchool, `select public.re_application_access('${CANARY.idPrefix}000000000501')`),
    }))
    expect(seen).toEqual({
      brother: { ok: "" },
      sister: { refused: 'no_access ({"school": "secondary"})' },
      missing: { refused: "not_found" },
      admin: { ok: "" },
      herReApplication: { refused: 'no_access ({"school": "secondary"})' },
      noReApplication: { refused: "not_found" },
      noSchool: { refused: 'no_access ({"school": "primary"})' },
      reApplicationNoSchool: { refused: 'no_access ({"school": "secondary"})' },
    })
  })
})

// Part 3b (#617): writes about the brother's family compare, check and
// change only the children the caller may see. The parent is one record, so
// a name or number change still reaches the canary's parent.
describe("family writes about the brother count only the children the caller may see", () => {
  const OTHER_CONTACT = "c0c00616-0000-4000-8000-000000000b01"
  const OTHER_LEAD = "b5b50000-0000-4000-8000-000000000b02"
  const OTHER_PHONE = "+255799616077"

  // Another family on OTHER_PHONE with a child named `name` in `className`.
  const otherFamily = (name: string, className: string) => [
    `insert into public.guardian_contacts (id, full_name, phone, origin) values ('${OTHER_CONTACT}', 'ZAINABU KANARI', '${OTHER_PHONE}', 'front_desk')`,
    `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship)
     select '${OTHER_LEAD}', free.number, '${name}', '${className}', 2027, 'Day', 'Applied', '${OTHER_CONTACT}', 'Mother'
     from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
           where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free`,
  ]

  const result = (answer: Answer) => ("ok" in answer ? (answer.ok as { result?: string } | null)?.result ?? "ok" : answer.refused)

  test("a contact edit given the children the caller sees is saved, and a relationship is copied to those children only", async () => {
    const seen = await withFamily([], async (_number, call) => {
      const edit = (ids: string) =>
        `select public.update_guardian_contact_for_lead('${CANARY.siblingId}', '${CANARY.contactId}', '{"relationship": "Father"}'::jsonb, ${ids})`
      const staff = await call(primaryOnly, edit(`array['${CANARY.siblingId}']::uuid[]`))
      const admin = await call(SUPER_ADMIN.userId, edit(`array['${CANARY.siblingId}']::uuid[]`))
      // Saved, then read back as the system.
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly, role: "authenticated" })])
      await sql.query("set local role authenticated")
      await sql.query(edit(`array['${CANARY.siblingId}']::uuid[]`))
      await sql.query("reset role")
      const { rows } = await sql.query<{ id: string; relationship: string }>(
        "select id, custodian_relationship as relationship from public.leads where id = any ($1::uuid[]) order by id",
        [[CANARY.siblingId, CANARY.leadId]],
      )
      return { staff: result(staff), admin: result(admin), relationships: Object.fromEntries(rows.map((r) => [r.id, r.relationship])) }
    })
    expect(seen).toEqual({
      staff: "updated",
      // The Super Admin sees both children: the brother alone is out of date.
      admin: "children_changed",
      relationships: { [CANARY.siblingId]: "Father", [CANARY.leadId]: "Mother" },
    })
  })

  test("a new number checks the children the caller sees, against students the caller sees", async () => {
    const seen = await withFamily([], async (_number, call) => {
      const edit = `select public.update_guardian_contact('${CANARY.contactId}', '{"phone": "${OTHER_PHONE}"}'::jsonb, array['${CANARY.siblingId}']::uuid[], '${CANARY.siblingId}')`
      const out: Record<string, string> = {}
      // The canary's name on another family's STD 4 child at the new number: she is hidden,
      // so she isn't checked and the other child, not a duplicate of the brother, is no match.
      await sql.query("savepoint family")
      for (const statement of otherFamily(`QUILLA ${CANARY.nameToken} HAMISI`, "STD 4")) await sql.query(statement)
      out.hiddenChild = result(await call(primaryOnly, edit))
      await sql.query("rollback to savepoint family")
      // The brother's name on a FORM 3 student at the new number: that student is hidden too.
      for (const statement of otherFamily("TUMAINI KANARI HAMISI", "FORM 3")) await sql.query(statement)
      out.hiddenMatch = result(await call(primaryOnly, edit))
      await sql.query("update public.leads set class_name = 'STD 4' where id = $1", [OTHER_LEAD])
      out.seenMatch = result(await call(primaryOnly, edit))
      return out
    })
    expect(seen).toEqual({ hiddenChild: "updated", hiddenMatch: "updated", seenMatch: "duplicate" })
  })

  test("a Family match is confirmed or rejected with the children the caller sees, and every child moves", async () => {
    const pending = [
      ...otherFamily("NURU KANARI", "STD 5"),
      `update public.guardian_contacts set pending_family_match_id = '${OTHER_CONTACT}' where id = '${CANARY.contactId}'`,
    ]
    const seen = await withFamily(pending, async (_number, call) => {
      const ids = `array['${CANARY.siblingId}']::uuid[]`
      const reject = result(await call(primaryOnly, `select public.reject_family_match('${CANARY.siblingId}', ${ids})`))
      const adminConfirm = result(await call(SUPER_ADMIN.userId, `select public.confirm_family_match('${CANARY.siblingId}', ${ids})`))
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly, role: "authenticated" })])
      await sql.query("set local role authenticated")
      const { rows } = await sql.query("select public.confirm_family_match($1, $2::uuid[]) as answer", [CANARY.siblingId, [CANARY.siblingId]])
      await sql.query("reset role")
      const moved = await sql.query<{ n: number }>("select count(*)::int as n from public.leads where guardian_contact_id = $1 and id = any ($2::uuid[])", [
        OTHER_CONTACT,
        [CANARY.siblingId, CANARY.leadId],
      ])
      return { reject, adminConfirm, confirm: (rows[0].answer as { result: string }).result, moved: moved.rows[0].n }
    })
    expect(seen).toEqual({ reject: "ok", adminConfirm: "children_changed", confirm: "confirmed", moved: 2 })
  })

  // The father's-name question when a student's details are edited (the
  // lead's call): it never names a child the caller may not see or that
  // child's father. Both count in the group by their names; her father's
  // name is one letter from the new one.
  test("editing the brother's father's name to one close to hers asks nothing about her", async () => {
    const setup = [
      `update public.sibling_group_members set basis = 'matched' where lead_id = '${CANARY.leadId}'`,
      `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
       values ('${CANARY.siblingId}', '${GROUP}', false, 'matched', 'sibling_link', now())
       on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, joined_at = excluded.joined_at`,
    ]
    const seen = await withFamily(setup, async (number, call) => {
      const edit = `select public.update_lead_details('${CANARY.siblingId}', '{"father_full_name": "HAMISI JUMA ZZBABO"}'::jsonb)`
      const staff = await call(primaryOnly, edit)
      const admin = await call(SUPER_ADMIN.userId, edit)
      return {
        staff: result(staff),
        staffFather: JSON.stringify(staff).includes("ZZBABA"),
        admin: result(admin).split(" (")[0],
        adminFather: JSON.stringify(admin).includes("ZZBABA"),
      }
    })
    expect(seen).toEqual({ staff: "updated", staffFather: false, admin: "father_name_question", adminFather: true })
  })
})

// School split, part 3c: the Activity log.
describe("the Activity log leaves out the brother's sister in the other school", () => {
  const FREE_NUMBER =
    "(select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free"
  const SEEN_CHILD = "b5b50000-0000-4000-8000-000000000e01"
  const HIDDEN_CHILD = `${CANARY.idPrefix}000000000e02`
  const BOTH_FORM = "b5b50000-0000-4000-8000-000000000e03"
  const HIDDEN_FORM = "b5b50000-0000-4000-8000-000000000e04"

  // Two Applied children of the canary's family sent on an Admission form two
  // days ago, one in STD 1 and one in FORM 1, and a second form with only the
  // FORM 1 child.
  const FORMS = [
    ...[
      [SEEN_CHILD, "NEEMA KANARI HAMISI", "STD 1"],
      [HIDDEN_CHILD, `ZAWADI ${CANARY.nameToken} HAMISI`, "FORM 1"],
    ].map(
      ([id, name, className]) =>
        `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, created_at)
         select '${id}', free.number, '${name}', '${className}', 2027, 'Day', 'Applied', '${CANARY.contactId}', 'Mother', now() - interval '2 days' from ${FREE_NUMBER}`,
    ),
    ...[
      [BOTH_FORM, [SEEN_CHILD, HIDDEN_CHILD]],
      [HIDDEN_FORM, [HIDDEN_CHILD]],
    ].map(
      ([key, children]) =>
        `insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes, created_at)
         select '${key}', repeat('c', 64), ${children.length}, '${CANARY.contactId}',
                jsonb_object_agg(x.position - 1, jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number)),
                now() - interval '2 days'
         from unnest(array['${(children as string[]).join("','")}']::uuid[]) with ordinality as x (id, position)
         join public.leads l on l.id = x.id`,
    ),
  ]

  test("the brother's last Sibling fee edit, read with the group, carries its note and none of her fees", async () => {
    // CANARY_SETUP saves an edit on the brother whose changes hold her fee.
    const seen = await withFamily(
      [...IN_GROUP, `update public.sibling_fee_edits set note = 'Fixed after the call' where lead_id = '${CANARY.siblingId}'`],
      async (number, call) => {
        const lastEdit = async (userId: string) => {
          const answer = await call(userId, `select public.explain_sibling_group('${CANARY.siblingId}')`)
          if (!("ok" in answer)) return answer
          const members = (answer.ok as { members: { lead_id: string; fee_edit?: Record<string, unknown> | null }[] }).members
          const edit = members.find((m) => m.lead_id === CANARY.siblingId)?.fee_edit ?? null
          return {
            keys: edit && Object.keys(edit).sort().join(),
            note: edit?.note,
            mentions: mentions({ ok: edit }, number),
            leaks: leaks(answer, number),
          }
        }
        return { staff: await lastEdit(primaryOnly), admin: await lastEdit(SUPER_ADMIN.userId) }
      },
    )
    const keys = "created_at,edit_id,note,reason,staff_id,staff_name,value"
    expect(seen.staff).toEqual({ keys, note: "Fixed after the call", mentions: false, leaks: [] })
    expect(seen.admin).toMatchObject({ keys, note: "Fixed after the call", mentions: false })
  })

  // Today's whole Activity log, page by page. Other tests write to today's
  // log at the same time, so an entry made now can be past the first page.
  async function wholeDay(call: (userId: string, query: string) => Promise<Answer>, userId: string): Promise<Answer> {
    const rows: unknown[] = []
    for (let offset = 0; ; offset += 100) {
      const answer = await call(userId, `select public.home_activity(public.tanzania_today(), ${offset}, 100)`)
      if (!("ok" in answer)) return answer
      const page = (answer.ok as { rows: unknown[] }).rows
      rows.push(...page)
      if (page.length < 100) return { ok: { rows } }
    }
  }

  test("a Sibling request on the brother names his sister only to those who see her", async () => {
    const REQUEST = "b5b50000-0000-4000-8000-000000000e05"
    const seen = await withFamily(
      [
        ...IN_GROUP,
        `insert into public.discount_requests (id, lead_id, kind, note, requested_by, state, decided_at, withdrawn_reason, group_id, sibling_of_lead_id)
         values ('${REQUEST}', '${CANARY.siblingId}', 'sibling', 'Same mother', (select id from public.staff_members order by id limit 1),
                 'withdrawn', now(), 'left_group', '${GROUP}', '${CANARY.leadId}')`,
      ],
      async (number, call) => {
        const named = async (userId: string) => {
          const answer = await wholeDay(call, userId)
          if (!("ok" in answer)) return answer
          const rows = (answer.ok as { rows: { kind: string; id: string }[] }).rows
          const row = rows.find((each) => each.kind === "discount_request" && each.id === REQUEST)
          return {
            found: row !== undefined,
            named: JSON.stringify(row ?? null).includes(CANARY.nameToken),
            mentions: mentions({ ok: rows }, number),
          }
        }
        return { staff: await named(primaryOnly), admin: await named(SUPER_ADMIN.userId) }
      },
    )
    expect(seen.staff).toEqual({ found: true, named: false, mentions: false })
    expect(seen.admin).toMatchObject({ found: true, named: true })
  })

  test("an expected Admission form lists only the children the caller sees, and goes when none is left", async () => {
    const seen = await withFamily(FORMS, async (number, call) => {
      const expected = async (userId: string) => {
        const answer = await wholeDay(call, userId)
        if (!("ok" in answer)) return answer
        const rows = (answer.ok as { rows: { kind: string; id: string; children?: { lead_id: string }[] }[] }).rows
        return {
          forms: Object.fromEntries(
            rows
              .filter((row) => row.kind === "expected" && [BOTH_FORM, HIDDEN_FORM].includes(row.id))
              .map((row) => [row.id, (row.children ?? []).map((child) => child.lead_id)]),
          ),
          mentions: mentions({ ok: rows }, number) || JSON.stringify(rows).includes(HIDDEN_CHILD),
        }
      }
      return { staff: await expected(primaryOnly), admin: await expected(SUPER_ADMIN.userId) }
    })
    expect(seen).toEqual({
      staff: { forms: { [BOTH_FORM]: [SEEN_CHILD] }, mentions: false },
      admin: { forms: { [BOTH_FORM]: [SEEN_CHILD, HIDDEN_CHILD], [HIDDEN_FORM]: [HIDDEN_CHILD] }, mentions: true },
    })
  })
})
