import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test, vi } from "vitest"

const session = vi.hoisted(() => ({ client: undefined as unknown }))
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }))
vi.mock("@/app/staff/session", async () => {
  const { getStaffUser } = await import("@/lib/services/staff-auth")
  return {
    requireStaff: async () => {
      const staff = await getStaffUser(session.client as SupabaseClient)
      if (!staff.ok) throw new Error("not signed in")
      return staff.data
    },
  }
})

import { POST } from "@/app/staff/enrollments/export/route"
import { printEnrollments } from "@/app/staff/enrollments/file-actions"
import { schoolOfClass } from "@/lib/school-of-class"
import type { LeadClass } from "@/lib/services/leads"

import { createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"

// Export and Print of the Enrollments table (#826) from the request to the
// file, on real sessions over the seeded 2027 year: what each person gets, and
// what a request made by hand gets.

type Person = { id: string; client: SupabaseClient }
const people = {} as Record<"plain" | "money" | "contacts" | "both" | "primary" | "noSchool", Person>

beforeAll(async () => {
  const permissions = {
    plain: ["leads.view"],
    money: ["leads.view", "payments.view"],
    contacts: ["leads.view", "leads.export"],
    both: ["leads.view", "payments.view", "leads.export"],
    primary: ["leads.view", "payments.view", "leads.export", "school.primary"],
  }
  for (const [name, held] of Object.entries(permissions)) {
    const staff = await createThrowawayStaff(held)
    people[name as keyof typeof people] = { id: staff.id, client: await signedIn(staff) }
  }
  const none = await createThrowawayStaff(["leads.view", "leads.export"], { noSchool: true })
  people.noSchool = { id: none.id, client: await signedIn(none) }
})

const PLAIN = ["status", "since", "student", "admission", "class", "boarding", "stream", "gender"]
const MONEY = ["enrolled_by", "fee", "discount", "paid", "balance", "next", "due"]
const SCOPES = ["current_view", "unfiltered", "full"]
const PHONE = /\+255|Custodian phone/
const MONEY_WORDS = /First instalment|Deposit|Fee waived|TZS|Balance|School fee|Enrolled by|Discount|instalment/

async function file(who: Person, scope: string, columns: readonly string[], list = "") {
  session.client = who.client
  const body = new URLSearchParams([["year", "2027"], ["scope", scope], ["output", "csv"], ["list", list], ...columns.map((key) => ["col", key])])
  const answer = await POST(new Request("https://staff.example/x", { method: "POST", body }) as never)
  const text = (await answer.text()).replace("\ufeff", "")
  return { status: answer.status, text, rows: text.trim().split("\r\n").map((line) => line.split(",")) }
}
async function paper(who: Person, scope: string, columns: readonly string[], list = "") {
  session.client = who.client
  return printEnrollments({ year: "2027", scope, list, columns })
}
const logsOf = (who: Person) =>
  inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query("select columns, row_count, output, filters from public.export_log where exported_by = $1 order by exported_at", [who.id])
    return rows as { columns: string[]; row_count: number; output: string; filters: object }[]
  })

describe("each person's files and pages", () => {
  test.each(SCOPES)("%s", async (scope) => {
    for (const name of ["plain", "money", "contacts", "both"] as const) {
      const who = people[name]
      const seesMoney = name === "money" || name === "both"
      const seesPhones = name === "contacts" || name === "both"
      const asked = seesMoney ? [...PLAIN, ...MONEY] : PLAIN
      const taken = await file(who, scope, asked)
      const printed = await paper(who, scope, asked)
      if (!printed.ok) throw new Error(printed.message)
      expect(taken.status).toBe(200)
      expect(taken.rows.length).toBeGreaterThan(1)
      const held = [...asked, ...(scope === "full" ? ["custodian", ...(seesPhones ? ["custodian_phone"] : [])] : [])]
      const [exported, printout] = (await logsOf(who)).slice(-2)
      expect([exported.columns, exported.output, exported.filters]).toEqual([held, "csv", { scope, enrollment_year: 2027 }])
      expect([printout.columns, printout.output]).toEqual([held, "print"])
      expect(taken.rows[0]).toHaveLength(held.length)
      expect(exported.row_count).toBe(taken.rows.length - 1)
      expect(printout.row_count).toBe(printed.table.rows.length)
      for (const words of [taken.text, JSON.stringify(printed.table)]) {
        expect(PHONE.test(words), `${name}: a phone`).toBe(scope === "full" && seesPhones)
        expect(MONEY_WORDS.test(words), `${name}: money`).toBe(seesMoney)
      }
    }
  })

  test("Full table names the seeded student's custodian", async () => {
    const { rows } = await file(people.both, "full", ["student"])
    const at = (label: string) => rows[0].indexOf(label)
    const row = rows.find((each) => each[at("Admission Number")] === "ADMSN-90902")!
    const seeded = await inRolledBackTransaction(async (sql) => (await sql.query("select c.full_name, c.phone from public.leads l join public.guardian_contacts c on c.id = l.guardian_contact_id where l.admission_number = 'ADMSN-90902'")).rows[0])
    expect([row[at("Student")], row[at("Status")], row[at("Paid")]]).toEqual(["JUMA MALIPO", "Deposit", "300000"])
    expect(row[at("Custodian")]).toBe(seeded.full_name.toUpperCase())
    expect(row[at("Custodian phone")].replace(/[' ]/g, "")).toBe(seeded.phone)
  })

  test("hold only the students of the person's school", async () => {
    for (const scope of SCOPES) {
      const classes = (await file(people.primary, scope, ["class"])).rows
      const at = classes[0].indexOf("Class")
      expect(classes.length).toBeGreaterThan(1)
      expect(classes.slice(1).filter((row) => schoolOfClass(row[at] as LeadClass) !== "primary")).toEqual([])
      expect(await paper(people.primary, scope, ["class"])).toMatchObject({ ok: true, table: { school: "Al-Rahmah Pre & Primary School" } })
    }
  })
})

test("a request made by hand gets no money, phone or student the person may not have, and leaves no record", async () => {
  const before = { plain: (await logsOf(people.plain)).length, money: (await logsOf(people.money)).length }
  for (const scope of SCOPES) {
    for (const column of [...MONEY, "custodian", "custodian_phone"]) {
      const refused = await file(people.plain, scope, ["student", column])
      expect([column, refused.status, refused.text]).toEqual([column, 400, "This could not be read. Reload the page and try again."])
      expect(await paper(people.plain, scope, ["student", column])).toMatchObject({ ok: false })
    }
    expect((await file(people.money, scope, ["student", "custodian_phone"])).status).toBe(400)
    expect(await file(people.noSchool, scope, ["student"])).toMatchObject({ status: 403, text: "Your role can’t see students." })
  }
  expect({ plain: (await logsOf(people.plain)).length, money: (await logsOf(people.money)).length }).toEqual(before)
  expect(await logsOf(people.noSchool)).toEqual([])
  // A money filter or sort in the address changes nothing for someone without payments.view.
  // Other test files add students of the year meanwhile, so it looks for the seeded ones: a Deposit, a First instalment and an Enrolled.
  const seeded = ["ADMSN-90902", "ADMSN-90903", "ADMSN-90904"]
  const orderOf = async (list: string) => (await file(people.plain, "current_view", ["admission"], list)).rows.map(([number]) => number).filter((number) => seeded.includes(number))
  const order = await orderOf("")
  expect([...order].sort()).toEqual(seeded)
  for (const guess of ["fee=0..1", "status=Deposit", "discount=None", "sort=balance&dir=asc", "sort=balance&dir=desc"]) expect([guess, await orderOf(guess)]).toEqual([guess, order])
})
