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
// Line endings as Git may check them out on Windows.
const sql = readFileSync(join(root, "scripts", "demo-site", "demo-data.sql"), "utf8").replaceAll("\r\n", "\n")
// The script without its comments, so a commented-out line never counts.
const code = sql
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n")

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
const students: Student[] = [...code.matchAll(/^\s*\(\s*(\d+), (20\d\d), '([a-z_]+)',(.*)\),?$/gm)].map((row) => {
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
  const body = code.slice(code.indexOf("do $demo$"))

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
    expect(lastGuard).toBeGreaterThan(-1)
    // Up to its last guard the block only reads: today's date in Tanzania,
    // the database's comment and the staff list.
    const reads = ":= public.tanzania_today();"
    const beforeGuards = body.slice(0, lastGuard)
    expect(beforeGuards.split(reads)).toHaveLength(2)
    const rest = beforeGuards.replace(reads, "")
    // Every way the block reaches something that writes, impersonates or
    // switches triggers off.
    for (const write of ["pg_temp.", "perform ", ":= public.", "insert into", "update ", "delete ", "set local ", "set_config", "execute "]) {
      expect(rest, write).not.toContain(write)
    }
    // And the writing does start after it.
    expect(body.indexOf("perform pg_temp.demo_as(", lastGuard)).toBeGreaterThan(lastGuard)
  })

  // Before the guards run, only definitions: helpers and a report table that
  // live in the session's temporary schema and change nothing by being made.
  it("defines only temporary helpers before the guards", () => {
    const before = code.slice(0, code.indexOf("do $demo$"))
    const statements = before
      .replace(/\$f\$[\s\S]*?\$f\$/g, "$f$ $f$")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean)

    expect(statements).toHaveLength(7)
    expect(statements.filter((statement) => statement.startsWith("create or replace function pg_temp.demo_"))).toHaveLength(6)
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

  // Found by name or number, a student staff had renamed would be made a
  // second time on the next run.
  it("are found again by their form's own key, whatever staff have changed since", () => {
    expect(code).toContain("form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;")
    expect(code).toMatch(
      /select l\.\* into lead_row\s+from public\.admission_submissions a\s+join public\.leads l on l\.id = \(a\.outcomes -> '0' ->> 'lead_id'\)::uuid\s+where a\.submission_key = form_key;/,
    )
    expect(code).toMatch(/answer := public\.submit_admission_form_child\(\s+form_key,/)
    expect(code).not.toContain("student_name_key")
    expect(code).toContain("if answer ->> 'result' <> 'created' or (answer ->> 'replayed')::boolean then")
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

  // A student anyone has touched since keeps their dates: moving them would
  // put a registration or a follow-up made today into the future.
  it("a later run moves only students still exactly as the script left them", () => {
    const untouched = "and pg_temp.demo_last_touch(lead_row.id) < pg_temp.demo_at(anchor + 1, time '00:00') then"
    const starts = code.indexOf("if s.plan = 'applied' then")
    const turns = code.indexOf("elsif s.plan = 'interviewed' then")
    const ends = code.indexOf("answer := public.submit_admission_form_child(")
    expect(starts).toBeGreaterThan(-1)
    expect(turns).toBeGreaterThan(starts)
    expect(ends).toBeGreaterThan(turns)
    const applied = code.slice(starts, turns)
    const interviewed = code.slice(turns, ends)

    expect(applied).toContain("if lead_row.status = 'Applied' and lead_row.closure is null and lead_row.visit_date is null")
    expect(applied).toContain("and not exists (select 1 from public.interviews i where i.lead = lead_row.id)")
    expect(applied).toContain(untouched)
    expect(interviewed).toContain("if lead_row.status = 'Interviewed' and lead_row.closure is null")
    expect(interviewed).toContain("and interview_count = 1 and anchor is not null")
    expect(interviewed).toContain("and waiting_interview.result = 'Passed' and waiting_interview.fee_status = 'Paid'")
    expect(interviewed).toContain("and not exists (select 1 from public.school_fee_payments p where p.lead_id = lead_row.id)")
    expect(interviewed).toContain(untouched)
    expect(code.match(/perform pg_temp\.demo_shift_lead\(/g)).toHaveLength(2)
  })
})

describe("the helpers that write dates", () => {
  const helper = (name: string) => {
    const start = code.indexOf(`create or replace function pg_temp.${name}(`)
    return code.slice(start, code.indexOf("$f$;", start))
  }

  // A later time is someone's deadline, such as a confirmation number's expiry.
  it("stamp only times written between the run's start and now", () => {
    const stamp = helper("demo_stamp")
    // Read after the seats are given, so what that writes is stamped as well.
    expect(stamp.indexOf("until_now := clock_timestamp();")).toBeGreaterThan(stamp.indexOf("perform public.flush_seat_queue();"))
    expect(stamp.indexOf("until_now := clock_timestamp();")).toBeLessThan(stamp.indexOf("set local session_replication_role = replica;"))
    expect(stamp).toContain("where %2$I >= $1 and %2$I <= $3")
    expect(stamp).toContain("using run_start, happened, until_now;")
  })

  it("stamp a block only when it wrote something", () => {
    const stamps = [...code.matchAll(/^( *)perform pg_temp\.demo_stamp\(run_start, (timestamptz '[^']+'|year_spec\.set_up_at)\);$/gm)]
    expect(stamps).toHaveLength(3)
    for (const stamp of stamps) {
      const before = code.slice(0, stamp.index).trimEnd().split("\n").at(-1)
      expect(before?.trim()).toBe("if wrote then")
    }
  })

  it("count as a student's own only rows that point at them by lead_id or lead", () => {
    const tables = helper("demo_lead_tables")
    expect(tables).toContain("c.confrelid = 'public.leads'::regclass")
    expect(tables).toContain("c.conrelid <> 'public.leads'::regclass")
    expect(tables).toContain("a.attname in ('lead_id', 'lead')")
  })

  // Correcting a parent's name or number writes only an audit entry on the
  // family contact, with no student named.
  it("count a correction to the parent's details as a touch", () => {
    const touch = helper("demo_last_touch")
    expect(touch).toContain("join public.audit_log a on a.table_name = 'guardian_contacts' and a.row_id = l.guardian_contact_id")
    expect(touch).toContain("return greatest(latest, found);")
  })

  it("never move a family contact, its audit entries or its form, that another child shares", () => {
    const shift = helper("demo_shift_lead")
    const shared = "select 1 from public.leads o where o.guardian_contact_id = l.guardian_contact_id and o.id <> l.id"
    expect(shift.split(shared)).toHaveLength(4)
    expect(shift).toContain("select 'audit_log', 'row_id', l.guardian_contact_id, ' and table_name = ''guardian_contacts'''")
    expect(shift).toContain("format(' and outcomes -> ''0'' ->> ''lead_id'' = %L', student::text)")
  })

  it("switch triggers back on in the same helper that switched them off", () => {
    for (const name of ["demo_stamp", "demo_shift_lead"]) {
      const text = helper(name)
      expect(text.indexOf("set local session_replication_role = replica;"), name).toBeGreaterThan(-1)
      expect(text.lastIndexOf("set local session_replication_role = origin;"), name).toBeGreaterThan(text.indexOf("set local session_replication_role = replica;"))
    }
    expect(code.match(/session_replication_role = replica/g)).toHaveLength(2)
  })
})
