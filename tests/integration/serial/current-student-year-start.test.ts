import { randomUUID } from "node:crypto"

import { expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { addCurrentStudent } from "../../support/current-students"
import { actAsStaff, inRolledBackTransaction } from "../../support/db"
import { ACCOUNTANT } from "../../support/fixtures"
import { streamYears, today } from "../../support/streams"

// The Academic-year start enrols a current student who has no custodian, and
// counts them (#581). The sweep reaches every year's leads and holds their
// locks until this transaction ends, and the test runs it twice, so it lives
// in the integration-serial project, which runs alone (vitest.config.ts).

const yearAndClasses = streamYears()

test("the Academic-year start enrols and counts a current student with no custodian", async () => {
  const { year, classes: [c] } = await yearAndClasses(1)
  const start = `${year}-01-10`
  await inRolledBackTransaction(async (sql) => {
    await sql.query("select public.set_audit_actor('system')")
    await sql.query("update public.fee_schedules set academic_year_start = $2 where enrollment_year = $1", [year, start])
    // Everyone else the date would enrol goes first, so the second run counts this student alone.
    await sql.query("select public.enrol_from_academic_year_start($1)", [start])

    const student = await addCurrentStudent(sql, year, c)
    const fee = (await sql.query<{ first_amount: number }>("select first_amount from public.lead_fee_amounts($1)", [student])).rows[0]
    await actAsStaff(sql, ACCOUNTANT.id)
    await sql.query("select public.record_school_fee_payment($1, 'first_instalment', $2, $3, $4)", [student, fee.first_amount, today, randomUUID()])
    await sql.query("reset role")
    // Paid to the First instalment before the year starts: not Enrolled yet.
    expect((await sql.query<{ status: string }>("select status::text from public.leads where id = $1", [student])).rows[0].status).toBe("Interviewed")

    const { rows } = await sql.query<{ enrolled: number }>("select public.enrol_from_academic_year_start($1) as enrolled", [start])
    expect(rows[0].enrolled).toBe(1)
    expect((await sql.query<{ status: string }>("select status::text from public.leads where id = $1", [student])).rows[0].status).toBe("Enrolled")
  })
})
