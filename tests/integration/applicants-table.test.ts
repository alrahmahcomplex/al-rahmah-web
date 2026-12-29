import { randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { readApplicantRows } from "@/app/staff/applicants/applicant-rows"
import { APPLICANTS_SOURCE } from "@/app/staff/applicants/table-source"
import type { Permission } from "@/lib/permissions"
import { listAssigneeNames } from "@/lib/services/applicant-assignees"
import { EMPTY_TABLE } from "@/lib/table-page"

import { asSystem, createThrowawayStaff, signedIn, unusedAdmissionNumber } from "../support/db"
import { discountPhone, leadWithCode } from "../support/discount-codes"
import { MANAGER } from "../support/fixtures"

// The Applicants table's rows against local Supabase (#819): the page, Export
// and Print read them the same way, on the person's own session, so each holds
// only the applicants of the schools that person sees (ADR 0011).

// One import whose applicants are in both schools and in two years.
async function importOfBothSchools() {
  const [primary, secondary, other] = [randomUUID(), randomUUID(), randomUUID()]
  const numbers = [await unusedAdmissionNumber(), await unusedAdmissionNumber(), await unusedAdmissionNumber()]
  const batch = await asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string }>(
      `insert into public.import_batches (kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count)
       values ('students', 'table.csv', $1, 3, 3, 0, 0) returning id`,
      [MANAGER.id],
    )
    const contact = await sql.query<{ id: string }>("insert into public.guardian_contacts (full_name, phone, origin) values ('Table Parent', $1, 'front_desk') returning id", [discountPhone()])
    const leads = [
      [primary, numbers[0], "STD 3", 2027, null],
      [secondary, numbers[1], "FORM 1", 2027, null],
      [other, numbers[2], "STD 3", 2028, "Girl"],
    ]
    for (const [id, number, className, year, gender] of leads) {
      await sql.query(
        `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, gender, status, visit_date,
             guardian_contact_id, import_batch_id, custodian_relationship)
         values ($1, $2, 'Table Kid', $3, $4, 'Day', $5, 'Visited', '2026-09-01', $6, $7, 'Mother')`,
        [id, number, className, year, gender, contact.rows[0].id, rows[0].id],
      )
    }
    return rows[0].id
  })
  return { batch, primary, secondary, other }
}

const asStaff = async (...permissions: Permission[]) => {
  const staff = await createThrowawayStaff(permissions)
  return { client: await signedIn(staff), viewer: { permissions } }
}

describe("the Applicants table's rows", () => {
  test("hold only the caller's school, on the page and in a file, for a year and for a link's list", async () => {
    const { batch, primary, secondary, other } = await importOfBothSchools()
    const both = [primary, secondary, other]
    const idsSeen = async (...schools: Permission[]) => {
      const { client, viewer } = await asStaff("leads.view", ...schools)
      const list = await readApplicantRows(client, viewer, { year: 2027, importBatchId: batch })
      const year = await readApplicantRows(client, viewer, { year: 2027 })
      const ask = { year: 2027, staff: viewer as never, state: { ...EMPTY_TABLE, own: { import: batch } } }
      const view = await APPLICANTS_SOURCE.readRows(client, { ...ask, scope: "current_view" })
      const full = await APPLICANTS_SOURCE.readRows(client, { ...ask, scope: "full" })
      if (!list.ok || !year.ok || !view.ok || !full.ok) throw new Error("could not read the rows")
      const ours = (rows: readonly { id: string }[]) => both.filter((id) => rows.some((row) => row.id === id))
      return { list: ours(list.data.rows), year: ours(year.data.rows), view: ours(view.data), full: ours(full.data) }
    }
    expect(await idsSeen("school.primary")).toEqual({ list: [primary, other], year: [primary], view: [primary, other], full: [primary] })
    expect(await idsSeen("school.secondary")).toEqual({ list: [secondary], year: [secondary], view: [secondary], full: [secondary] })
    expect(await idsSeen("school.primary", "school.secondary")).toEqual({ list: both, year: [primary, secondary], view: both, full: [primary, secondary] })
  })

  test("hold a parent's name and mobile only with leads.export, and the student's gender for everyone", async () => {
    const { batch, other } = await importOfBothSchools()
    const rowFor = async (...permissions: Permission[]) => {
      const { client, viewer } = await asStaff("leads.view", "school.primary", ...permissions)
      const read = await readApplicantRows(client, viewer, { year: 2028, importBatchId: batch })
      if (!read.ok) throw new Error(read.error)
      expect(read.data.stepsRead).toBe(true)
      return read.data.rows.find((row) => row.id === other)
    }
    expect(await rowFor()).toMatchObject({ gender: "Girl", status: "Visited", parent: null, parentMobile: null, whatsapp: null })
    expect(await rowFor("leads.export")).toMatchObject({ gender: "Girl", parent: "TABLE PARENT", parentMobile: expect.stringMatching(/^\+255\d{9}$/), whatsapp: null })
  })

  test("name an older address's assignee only when someone is assigned to them", async () => {
    const lead = await leadWithCode(null)
    const [assigned, idle] = [await createThrowawayStaff(["leads.view"]), await createThrowawayStaff(["leads.view"])]
    await asSystem((sql) => sql.query("insert into public.applicant_assignees (lead_id, staff_id, assigned_by) values ($1, $2, $2)", [lead, assigned.id]))
    const { client } = await asStaff("leads.view")
    const names = await listAssigneeNames(client, [assigned.id, idle.id, randomUUID()])
    expect(names.ok && [...names.data]).toEqual([[assigned.id, assigned.name]])
  })
})
