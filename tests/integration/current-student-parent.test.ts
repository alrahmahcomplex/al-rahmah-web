import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test } from "vitest"

import { addCurrentStudent } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { type FixtureStaff } from "../support/fixtures"
import { asOwner } from "../support/streams"

// Add a parent (#581, slice B3; prototype Class Seat Map v24): a current
// student whose file named no parent gets one through
// add_current_student_parent, under leads.edit. A number a Family on file
// holds leaves the new parent waiting on that Family. Every name and number
// is made up, and everything runs in a rolled-back transaction.

// A year no test claims: the students need no fee schedule or stream here.
const YEAR = 2040

let EDITOR: FixtureStaff
let HEAD: FixtureStaff
beforeAll(async () => {
  EDITOR = await createThrowawayStaff(["leads.view", "leads.edit"])
  // May remove and move current students, but not edit leads.
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
})

const phone = () => `07${String(randomInt(10_000_000, 100_000_000))}`

/** add_current_student_parent as `staff`: its answer, or the refusal and its field. Leaves `sql` acting as the owner. */
async function addAs(sql: Client, staff: { id: string }, leadId: string, fullName: string, number: string) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
  await sql.query("savepoint add_parent")
  try {
    const { rows } = await sql.query<{ r: { contact_id: string; family_match: boolean } }>(
      "select public.add_current_student_parent($1, $2, $3) as r",
      [leadId, fullName, number],
    )
    await sql.query("release savepoint add_parent")
    return { ok: true as const, ...rows[0].r }
  } catch (error) {
    await sql.query("rollback to savepoint add_parent")
    const { message, detail } = error as { message: string; detail?: string }
    return { ok: false as const, refused: message, field: detail ? (JSON.parse(detail) as { field?: string }).field : undefined }
  } finally {
    await asOwner(sql)
  }
}

async function custodian(sql: Client, leadId: string) {
  const { rows } = await sql.query<{
    contact_id: string | null
    relationship: string | null
    full_name: string | null
    phone: string | null
    whatsapp: string | null
    pending: string | null
  }>(
    `select l.guardian_contact_id as contact_id, l.custodian_relationship::text as relationship,
            g.full_name, g.phone, g.whatsapp, g.pending_family_match_id as pending
     from public.leads l left join public.guardian_contacts g on g.id = l.guardian_contact_id
     where l.id = $1`,
    [leadId],
  )
  return rows[0]
}

describe("add_current_student_parent", () => {
  test("gives a current student with no parent a new one: the name in capitals, the number as stored, no relationship, no Family match", async () => {
    await inRolledBackTransaction(async (sql) => {
      const student = await addCurrentStudent(sql, YEAR, "STD 4")
      const number = phone()
      const added = await addAs(sql, EDITOR, student, "  mzazi   wa  majaribio ", number)
      expect(added).toMatchObject({ ok: true, family_match: false })

      const after = await custodian(sql, student)
      const stored = (await sql.query<{ p: string }>("select public.normalize_phone($1) as p", [number])).rows[0].p
      expect(after).toEqual({
        contact_id: added.ok ? added.contact_id : null,
        relationship: null,
        full_name: "MZAZI WA MAJARIBIO",
        phone: stored,
        whatsapp: null,
        pending: null,
      })
    })
  })

  test("a number a Family on file holds leaves the new parent waiting on that Family, for staff to confirm", async () => {
    await inRolledBackTransaction(async (sql) => {
      const number = phone()
      await sql.query("select public.set_audit_actor('system')")
      const family = (
        await sql.query<{ id: string }>(
          "insert into public.guardian_contacts (full_name, phone, origin) values ('MZAZI WA FAMILIA', public.normalize_phone($1), 'front_desk') returning id",
          [number],
        )
      ).rows[0].id
      await addCurrentStudent(sql, YEAR, "STD 6", { contactId: family })
      const student = await addCurrentStudent(sql, YEAR, "STD 2")

      // The same number typed another way.
      const added = await addAs(sql, EDITOR, student, "MZAZI WA FAMILIA", `+255 ${number.slice(1)}`)
      expect(added).toMatchObject({ ok: true, family_match: true })
      const after = await custodian(sql, student)
      expect(after.pending).toBe(family)
      expect(after.contact_id).not.toBe(family)
    })
  })

  test("only staff who may edit leads may add one", async () => {
    await inRolledBackTransaction(async (sql) => {
      const student = await addCurrentStudent(sql, YEAR, "STD 4")
      expect(await addAs(sql, HEAD, student, "MZAZI MMOJA", phone())).toMatchObject({ ok: false, refused: "not_permitted" })
      expect((await custodian(sql, student)).contact_id).toBeNull()
    })
  })

  test("refuses a lead that is not a current student, one that has a parent already, and a removed one", async () => {
    await inRolledBackTransaction(async (sql) => {
      const applicant = (await sql.query<{ id: string }>("select id from public.leads where not current_student limit 1")).rows[0].id
      expect(await addAs(sql, EDITOR, applicant, "MZAZI MMOJA", phone())).toMatchObject({ ok: false, refused: "not_found" })
      expect(await addAs(sql, EDITOR, randomUUID(), "MZAZI MMOJA", phone())).toMatchObject({ ok: false, refused: "not_found" })

      const student = await addCurrentStudent(sql, YEAR, "STD 4")
      expect(await addAs(sql, EDITOR, student, "MZAZI WA KWANZA", phone())).toMatchObject({ ok: true })
      expect(await addAs(sql, EDITOR, student, "MZAZI WA PILI", phone())).toMatchObject({ ok: false, refused: "has_parent" })
      expect((await custodian(sql, student)).full_name).toBe("MZAZI WA KWANZA")

      const removed = await addCurrentStudent(sql, YEAR, "STD 5")
      await actAsStaff(sql, HEAD.id)
      await sql.query("select public.remove_current_student($1)", [removed])
      await asOwner(sql)
      expect(await addAs(sql, EDITOR, removed, "MZAZI MMOJA", phone())).toMatchObject({ ok: false, refused: "lead_closed" })
      expect((await custodian(sql, removed)).contact_id).toBeNull()
    })
  })

  test("refuses a name with no letters or too long, and a number that can't be read, naming the field", async () => {
    await inRolledBackTransaction(async (sql) => {
      const student = await addCurrentStudent(sql, YEAR, "STD 4")
      expect(await addAs(sql, EDITOR, student, "   ", phone())).toMatchObject({ ok: false, refused: "invalid", field: "full_name" })
      expect(await addAs(sql, EDITOR, student, "12345", phone())).toMatchObject({ ok: false, refused: "invalid", field: "full_name" })
      expect(await addAs(sql, EDITOR, student, "A".repeat(101), phone())).toMatchObject({ ok: false, refused: "invalid", field: "full_name" })
      expect(await addAs(sql, EDITOR, student, "MZAZI MMOJA", "not a number")).toMatchObject({ ok: false, refused: "invalid", field: "phone" })
      expect((await custodian(sql, student)).contact_id).toBeNull()
    })
  })
})
