import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { ROLE_TEMPLATES } from "@/lib/role-templates"

// scripts/demo-site/demo-data.sql makes the demo sites' invented data
// (docs/agents/hosted-services.md, "Demo sites"). It runs by hand on the demo
// Supabase project only, so no database test covers it. These checks hold the
// parts a careless edit would break: where the file lives, its guards, the
// roles it copies from the templates, and the students the owner asked for.

const root = join(__dirname, "..", "..")
const sql = readFileSync(join(root, "scripts", "demo-site", "demo-data.sql"), "utf8")

type Student = {
  n: number
  year: number
  plan: string
  applied: number
  visited: number
  interviewed: number
  paid: number
  declined: number
  instalments: boolean
}

// The rows of the students' VALUES list: ( n, year, 'plan', ...names..., applied, visited, interviewed, paid, declined, instalments, score)
const students: Student[] = [...sql.matchAll(/^\s*\(\s*(\d+), (20\d\d), '([a-z_]+)',(.*)\),?$/gm)].map((row) => {
  const rest = row[4].split(",").map((cell) => cell.trim())
  const numbers = rest.slice(-7)
  return {
    n: Number(row[1]),
    year: Number(row[2]),
    plan: row[3],
    applied: Number(numbers[0]),
    visited: Number(numbers[1]),
    interviewed: Number(numbers[2]),
    paid: Number(numbers[3]),
    declined: Number(numbers[4]),
    instalments: numbers[5] === "true",
  }
})

const of = (year: number, plan: string) => students.filter((s) => s.year === year && s.plan === plan)

describe("where the demo data lives", () => {
  it("is not a migration or a seed, and neither names the demo agent's code", () => {
    for (const folder of ["migrations", "seeds"]) {
      for (const file of readdirSync(join(root, "supabase", folder))) {
        const text = readFileSync(join(root, "supabase", folder, file), "utf8")
        expect(text, file).not.toContain("demo-site:")
        expect(text, file).not.toContain("ZHM-214")
      }
    }
  })
})

describe("the guards", () => {
  const body = sql.slice(sql.indexOf("do $demo$"))

  it("refuse a database without the demo marker, or with another project's", () => {
    expect(body).toContain("shobj_description(d.oid, 'pg_database')")
    expect(body).toContain("marker is null or marker not like 'demo-site:%'")
    expect(body).toContain("marker <> 'demo-site:' || demo_ref")
    expect(body.match(/raise exception 'not_the_demo_database'/g)).toHaveLength(3)
  })

  it("refuse a database holding staff from outside the demo domain", () => {
    expect(body).toContain("m.email not like '%@' || staff_domain")
  })

  it("come before anything is written or anyone is impersonated", () => {
    const lastGuard = body.lastIndexOf("raise exception 'not_the_demo_database'")
    for (const write of ["pg_temp.demo_as(", "pg_temp.demo_stamp(", "pg_temp.demo_shift_lead(", "perform public.", "insert into"]) {
      const first = body.indexOf(write)
      expect(first, write).toBeGreaterThan(lastGuard)
    }
  })

  // Before the guards run, only definitions: helpers and a report table that
  // live in the session's temporary schema and change nothing by being made.
  it("defines only temporary helpers before the guards", () => {
    const before = sql.slice(0, sql.indexOf("do $demo$"))
    const statements = before
      .replace(/\$f\$[\s\S]*?\$f\$/g, "$f$ $f$")
      .split("\n")
      .filter((line) => !line.startsWith("--"))
      .join("\n")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean)

    expect(statements).toHaveLength(5)
    expect(statements.filter((statement) => statement.startsWith("create or replace function pg_temp.demo_"))).toHaveLength(4)
    expect(statements.filter((statement) => /^create temp table demo_report \(.*\) on commit drop$/.test(statement))).toHaveLength(1)
  })
})

describe("the roles", () => {
  it.each(["Admissions Staff", "Admissions Manager", "Accountant"])("%s holds its template's permissions", (name) => {
    const template = ROLE_TEMPLATES.find((role) => role.name === name)
    const found = new RegExp(`\\(\\d, '${name}', array\\[([^\\]]+)\\]`).exec(sql)
    const permissions = [...(found?.[1] ?? "").matchAll(/'([a-z_.]+)'/g)].map((match) => match[1])

    expect(template).toBeDefined()
    expect([...permissions].sort()).toEqual([...(template?.permissions ?? [])].sort())
  })

  it("the Manager manages Admissions Staff, as its template says", () => {
    expect(ROLE_TEMPLATES.find((role) => role.name === "Admissions Manager")?.manages).toEqual(["Admissions Staff"])
    expect(sql).toMatch(/'reports\.view'\],\s+'Admissions Staff'\)/)
  })
})

describe("the students", () => {
  it("are 32, numbered 1 to 32, each with a family number of its own", () => {
    expect(students.map((s) => s.n)).toEqual(Array.from({ length: 32 }, (_, index) => index + 1))
    expect(sql).toContain(`family_phone := '+2557000006' || lpad(s.n::text, 2, '0');`)
  })

  it("2026 has 6 Enrolled and 2 Declined", () => {
    expect(of(2026, "enrolled")).toHaveLength(6)
    expect(of(2026, "declined_visited")).toHaveLength(1)
    expect(of(2026, "declined_passed")).toHaveLength(1)
    expect(students.filter((s) => s.year === 2026)).toHaveLength(8)
  })

  it("2027 has 2 Enrolled, 1 Declined for the interview, 10 Applied and 11 Interviewed", () => {
    expect(of(2027, "enrolled")).toHaveLength(2)
    expect(of(2027, "declined_failed")).toHaveLength(1)
    expect(of(2027, "applied")).toHaveLength(10)
    expect(of(2027, "interviewed")).toHaveLength(11)
    expect(students.filter((s) => s.year === 2027)).toHaveLength(24)
    expect(sql).toContain("perform public.decline_lead(new_lead, 'Did not pass interview', null);")
  })

  // The agent's reminders: 14 days waiting after applying, 7 after a Passed interview.
  it("the Applied applied 15 to 40 days ago and never visited", () => {
    const applied = of(2027, "applied")
    expect(Math.min(...applied.map((s) => s.applied))).toBe(15)
    expect(Math.max(...applied.map((s) => s.applied))).toBe(40)
    expect(applied.every((s) => s.visited === 0 && s.interviewed === 0 && s.paid === 0 && s.declined === 0)).toBe(true)
  })

  it("the Interviewed were interviewed 8 to 30 days ago and have paid no School fee", () => {
    const interviewed = of(2027, "interviewed")
    expect(Math.min(...interviewed.map((s) => s.interviewed))).toBe(8)
    expect(Math.max(...interviewed.map((s) => s.interviewed))).toBe(30)
    expect(interviewed.every((s) => s.paid === 0 && s.declined === 0)).toBe(true)
  })

  it("every step comes after the one before it", () => {
    for (const s of students) {
      if (s.visited) expect(s.visited, `student ${s.n} visited`).toBeLessThan(s.applied)
      if (s.interviewed) expect(s.interviewed, `student ${s.n} interviewed`).toBeLessThan(s.visited || s.applied)
      if (s.paid) {
        // A deposit and three instalments, 12 days apart, the last on the paid day.
        const firstPayment = s.paid + (s.instalments ? 36 : 0)
        expect(firstPayment, `student ${s.n} paid`).toBeLessThan(s.interviewed)
      }
      if (s.declined) expect(s.declined, `student ${s.n} declined`).toBeLessThan(s.interviewed || s.visited || s.applied)
    }
  })

  it("a later run moves only students still waiting where the script left them", () => {
    expect(sql).toContain("if lead_row.status = 'Applied' and lead_row.closure is null then")
    expect(sql).toContain("if lead_row.status = 'Interviewed' and lead_row.closure is null and anchor is not null")
    expect(sql).toContain("and not exists (select 1 from public.school_fee_payments p where p.lead_id = lead_row.id) then")
  })
})
