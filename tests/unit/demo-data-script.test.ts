import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { AGENT_CODE_PATTERN } from "@/lib/discount-code-rules"
import { ROLE_TEMPLATES } from "@/lib/role-templates"

// scripts/demo-site/demo-data.sql makes the demo sites' invented data
// (docs/agents/hosted-services.md, "Demo sites"). It runs by hand on the demo
// Supabase project only, so no database test covers it. These checks hold the
// parts a careless edit would break: where the file lives, its guards, the
// roles it copies from the templates, the agents and their students, and the
// 2026 school the owner asked for.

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
  agent: string
  className: string
  gender: string
  applied: number
  visited: number
  interviewed: number
  paid: number
  declined: number
  instalments: boolean
}

// The rows of the agents' students: ( n, year, 'plan', 'CODE', ...names..., applied, visited, interviewed, paid, declined, instalments, score)
const students: Student[] = [...code.matchAll(/^\s*\(\s*(\d+), (20\d\d), '([a-z_]+)',\s+'([A-Z]{3}-\d{3})',(.*)\),?$/gm)].map((row) => {
  const rest = row[5].split(",").map((cell) => cell.trim().replaceAll("'", ""))
  const numbers = rest.slice(-7)
  return {
    n: Number(row[1]),
    year: Number(row[2]),
    plan: row[3],
    agent: row[4],
    gender: rest[1],
    className: rest[9],
    applied: Number(numbers[0]),
    visited: Number(numbers[1]),
    interviewed: Number(numbers[2]),
    paid: Number(numbers[3]),
    declined: Number(numbers[4]),
    instalments: numbers[5] === "true",
  }
})

const agents = ["ZHM-214", "AAC-000"]
const of = (agent: string, year: number, plan: string) => students.filter((s) => s.agent === agent && s.year === year && s.plan === plan)

// The 2026 streams: ( place, 'CLASS', 'label', 'takes', children)
type Stream = { place: number; className: string; label: string; takes: string; children: number }
const streams: Stream[] = [...code.matchAll(/^\s*\(\s*(\d+), '([A-Z0-9 ]+)',\s+'([A-Z])', '(Boys|Girls|Mixed)',\s+(\d+)\),?$/gm)].map((row) => ({
  place: Number(row[1]),
  className: row[2],
  label: row[3],
  takes: row[4],
  children: Number(row[5]),
}))
const finalPlaces = (className: string) => (className.startsWith("FORM ") ? 45 : 40)

// The rest of the school: ( place, 'CLASS', boys, girls, boarding_every)
type ClassSpec = { className: string; boys: number; girls: number }
const school: ClassSpec[] = [...code.matchAll(/^\s*\(\s*\d+, '([A-Z0-9 ]+)',\s+(\d+), (\d+), \d\),?$/gm)].map((row) => ({
  className: row[1],
  boys: Number(row[2]),
  girls: Number(row[3]),
}))

describe("where the demo data lives", () => {
  it("is not a migration or a seed, and neither names the demo agents' codes", () => {
    for (const folder of ["migrations", "seeds"]) {
      for (const file of readdirSync(join(root, "supabase", folder))) {
        const text = readFileSync(join(root, "supabase", folder, file), "utf8")
        expect(text, file).not.toContain("demo-site:")
        for (const agent of agents) expect(text, file).not.toContain(agent)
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

  it("refuse a database holding staff from outside the demo domain, unless added after the demo Manager", () => {
    expect(body).toContain("m.email not like '%@' || staff_domain")
    // Staff the owner adds on the demo to train them (lead, 2026-12-03); a
    // database with no demo Manager accepts no outside address.
    expect(body).toContain("where lower(d.email) = manager_email and d.created_at < m.created_at")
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
    for (const write of ["pg_temp.", "perform ", ":= public.", "insert into", "update ", "delete ", "create ", "set local ", "set_config", "execute "]) {
      expect(rest, write).not.toContain(write)
    }
    // And the writing does start after it.
    expect(body.indexOf("perform pg_temp.demo_as(", lastGuard)).toBeGreaterThan(lastGuard)
  })

  // Before the guards run, only definitions: helpers and tables that live in
  // the session's temporary schema and change nothing by being made.
  it("defines only temporary helpers before the guards", () => {
    const before = code.slice(0, code.indexOf("do $demo$"))
    const statements = before
      .replace(/\$f\$[\s\S]*?\$f\$/g, "$f$ $f$")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean)

    expect(statements).toHaveLength(11)
    expect(statements.filter((statement) => statement.startsWith("create or replace function pg_temp.demo_"))).toHaveLength(8)
    expect(statements.filter((statement) => /^create temp table demo_[a-z_]+ \(.*\) on commit drop$/.test(statement))).toHaveLength(3)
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
    expect(sql).toMatch(/\(2, 'Admissions Manager', array\[[^\]]+\],\s+'Admissions Staff'\)/)
  })
})

describe("the agents", () => {
  it("are ZUBERI and ADAM, three names in capitals each, made through the agent import", () => {
    expect(code).toContain("(1, 'ZHM-214', 'ZUBERI HAMADI MWINYIMKUU')")
    expect(code).toContain("(2, 'AAC-000', 'ADAM AL-RAHMAH COMPLEX')")
    for (const agent of agents) expect(agent).toMatch(AGENT_CODE_PATTERN)
    expect(code).toContain("verdict := public.check_agent_import(import_rows) -> 0 -> 'verdict';")
    expect(code).toContain("answer := public.confirm_agent_import(")
    expect(code).toContain("'phone', null, 'whatsapp', null, 'email', null));")
  })

  // The owner's mobile is freed for a new sign-up, once: a sign-in made
  // after any removal is somebody's demo and stays.
  it("ZUBERI's sign-in is removed once, as the Agents screen removes it, with email self-confirm left open", () => {
    expect(code).toContain("if not exists (select 1 from public.agent_sign_in_removals r where r.agent_id = zuberi_id) then")
    expect(code).toContain("select si.login into zuberi_login from public.agent_sign_in(zuberi_id) si;")
    expect(code).toContain("answer := public.remove_agent_sign_in(zuberi_id, false, zuberi_login);")
    expect(code.match(/remove_agent_sign_in\(/g)).toHaveLength(1)
  })
})

describe("the agents' students", () => {
  it("are 64, numbered 1 to 64, 32 on each code, each with a family number of its own", () => {
    expect(students.map((s) => s.n)).toEqual(Array.from({ length: 64 }, (_, index) => index + 1))
    for (const agent of agents) expect(students.filter((s) => s.agent === agent), agent).toHaveLength(32)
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

  it.each(agents)("%s: 2026 has 6 Enrolled and 2 Declined", (agent) => {
    expect(of(agent, 2026, "enrolled")).toHaveLength(6)
    expect(of(agent, 2026, "declined_visited")).toHaveLength(1)
    expect(of(agent, 2026, "declined_passed")).toHaveLength(1)
    expect(students.filter((s) => s.agent === agent && s.year === 2026)).toHaveLength(8)
  })

  it.each(agents)("%s: 2027 has 2 Enrolled, 1 Declined for the interview, 10 Applied and 11 Interviewed", (agent) => {
    expect(of(agent, 2027, "enrolled")).toHaveLength(2)
    expect(of(agent, 2027, "declined_failed")).toHaveLength(1)
    expect(of(agent, 2027, "applied")).toHaveLength(10)
    expect(of(agent, 2027, "interviewed")).toHaveLength(11)
    expect(students.filter((s) => s.agent === agent && s.year === 2027)).toHaveLength(24)
    expect(sql).toContain("perform public.decline_lead(new_lead, 'Did not pass interview', null);")
  })

  // The owner asked for ADAM's two in November 2026: under 30 days before a
  // run in early December.
  it("ADAM's 2027 Enrolled pay once, less than 30 days before the run", () => {
    for (const s of of("AAC-000", 2027, "enrolled")) {
      expect(s.instalments, `student ${s.n}`).toBe(false)
      expect(s.paid, `student ${s.n}`).toBeLessThan(30)
    }
  })

  // The agent's reminders: 14 days waiting after applying, 7 after a Passed interview.
  it.each(agents)("%s: the Applied applied 15 to 40 days ago and never visited", (agent) => {
    const applied = of(agent, 2027, "applied")
    expect(Math.min(...applied.map((s) => s.applied))).toBe(15)
    expect(Math.max(...applied.map((s) => s.applied))).toBe(40)
    expect(applied.every((s) => s.visited === 0 && s.interviewed === 0 && s.paid === 0 && s.declined === 0)).toBe(true)
  })

  it.each(agents)("%s: the Interviewed were interviewed 8 to 30 days ago and have paid no School fee", (agent) => {
    const interviewed = of(agent, 2027, "interviewed")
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
    // The third moves the season's overdue follow-ups back (below).
    expect(code.match(/perform pg_temp\.demo_shift_lead\(/g)).toHaveLength(3)
  })
})

describe("the 2026 school", () => {
  const total = (list: Stream[]) => list.reduce((sum, s) => sum + s.children, 0)
  const secondary = streams.filter((s) => s.className.startsWith("FORM "))
  const primary = streams.filter((s) => !s.className.startsWith("FORM "))

  it("has the owner's 22 streams: 395 primary children, 482 secondary, 877 in all", () => {
    expect(streams.map((s) => s.place)).toEqual(Array.from({ length: 22 }, (_, index) => index + 1))
    expect(total(primary)).toBe(395)
    expect(total(secondary)).toBe(482)
    expect(total(streams)).toBe(877)
  })

  it("gives a primary stream 40 places and a secondary one 45, and fills none past them", () => {
    expect(code).toContain("case when v.class_name like 'FORM %' then 45 else 40 end as final_seats")
    for (const s of streams) expect(s.children, `${s.className} ${s.label} ${s.takes}`).toBeLessThanOrEqual(finalPlaces(s.className))
  })

  // The script checks the same before it writes (demo_plan_mismatch).
  it("plans the boys and girls each class's streams take, the agents' Enrolled included", () => {
    expect(school).toHaveLength(14)
    for (const spec of school) {
      const enrolled = students.filter((s) => s.year === 2026 && s.plan === "enrolled" && s.className === spec.className)
      const inClass = streams.filter((s) => s.className === spec.className)
      const boys = spec.boys + enrolled.filter((s) => s.gender === "Boy").length
      const girls = spec.girls + enrolled.filter((s) => s.gender === "Girl").length
      expect(boys + girls, spec.className).toBe(total(inClass))
      if (!inClass.some((s) => s.takes === "Mixed")) {
        expect(boys, `${spec.className} boys`).toBe(total(inClass.filter((s) => s.takes === "Boys")))
        expect(girls, `${spec.className} girls`).toBe(total(inClass.filter((s) => s.takes === "Girls")))
      }
    }
    expect(code).toContain("raise exception 'demo_plan_mismatch'")
  })

  it("brings each student in through the form, the interview and School-fee payments, with a number of their own", () => {
    const loop = code.slice(code.indexOf("for s in select * from demo_school c order by c.n loop"))
    expect(loop).toContain("family_phone := '+25570001' || lpad(s.n::text, 4, '0');")
    for (const step of [
      "public.submit_admission_form_child(",
      "public.register_for_interview(new_lead)",
      "public.set_interview_fee_status(the_interview, 'Paid')",
      "public.record_interview_result(the_interview, s.interviewed_on, 'Passed', s.score)",
      "public.release_result(the_interview, 'sms')",
      "public.record_school_fee_payment(",
    ]) {
      expect(loop, step).toContain(step)
    }
    // School numbers start at 101, after the agents' students.
    expect(code).toContain("100 + d.i as n,")
  })

  // The SQL editor gives up on a long query: a run stops before the next
  // student once its time is spent, and the next run carries on.
  it("stops a run between students once its time is spent", () => {
    expect(code).toContain("time_budget constant interval := interval '40 seconds';")
    expect(code).toMatch(/if clock_timestamp\(\) - run_start > time_budget then\s+exit;/)
  })

  it("shapes streams only through the Seats screen's functions, and seats nobody by hand", () => {
    const shape = code.slice(code.indexOf("create or replace function pg_temp.demo_shape_2026("), code.indexOf("create temp table demo_report"))
    for (const call of ["public.change_stream(", "public.open_stream(", "public.delete_stream("]) expect(shape, call).toContain(call)
    // No row is written by hand: every update is a helper's time shift.
    expect(code).not.toMatch(/insert into public\./)
    expect(code).not.toMatch(/delete from public\./)
    for (const update of code.matchAll(/update public\.([^\s]+)/g)) expect(update[1], update[0]).toBe("%I")
  })
})

describe("2027", () => {
  it("keeps only streams that hold a placed child, without their label", () => {
    const tidy = code.slice(code.indexOf("for a_stream in"), code.indexOf("The 2026 streams, shaped for the school"))
    expect(tidy).toContain("and not exists (select 1 from public.seat_placements p where p.stream_id = st.id)")
    expect(tidy).toContain("perform public.delete_stream(a_stream.id);")
    expect(tidy).toContain("perform public.change_stream(a_stream.id, null, a_stream.seats, a_stream.takes);")
    // No stream is opened for 2027.
    expect(code).toContain("if year_spec.school_year = 2026 then")
  })
})

// The 2027 students waiting at each step staff practise before a reset
// (owner, 2026-12-03: "enough students in every state").
describe("the 2027 students waiting at each step", () => {
  const spec = code.slice(code.indexOf("create temp table demo_waiting"), code.indexOf(") mother;"))
  const loop = code.slice(code.indexOf("for s in select * from demo_waiting"), code.indexOf("select m.id into admissions_staff from public.staff_members m"))
  const counts = Object.fromEntries([...spec.matchAll(/^\s*\(\d, '([a-z_]+)', (\d+)\),?$/gm)].map((row) => [row[1], Number(row[2])]))

  it("are 8 Visited, 10 with the fee unpaid, 10 with no result, 12 with the result unsent and 8 part-paid", () => {
    expect(counts).toEqual({ visited: 8, registered: 10, fee_paid: 10, result_unsent: 12, deposit: 8 })
  })

  it("carry no code, the year 2027, a form key past every other student's and an invented number", () => {
    expect(spec).toContain("2000 + sh.i as n")
    expect(loop).toContain("'enrollment_year', 2027")
    expect(loop).toContain("'discount_code', null")
    expect(loop).toContain("form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;")
    // +255 700 02x xxx: the invented range the demo never texts.
    expect(loop).toContain("family_phone := '+25570002' || lpad(s.i::text, 4, '0');")
  })

  it("go through the functions the app calls, each step stopping where its plan waits", () => {
    const order = [
      "public.submit_admission_form_child(",
      "if s.plan = 'visited' then",
      // Interview morning is the family's first time on campus: Visited and
      // registered, not Applied and registered.
      "public.record_visit(new_lead, today - s.interviewed_ago)",
      "public.register_for_interview(new_lead)",
      "if s.plan = 'registered' then",
      "public.set_interview_fee_status(the_interview, 'Paid')",
      "if s.plan = 'fee_paid' then",
      "public.record_interview_result(the_interview, today - s.interviewed_ago, s.result, s.score)",
      "if s.plan = 'result_unsent' then",
      "public.release_result(the_interview, 'sms')",
      "public.record_school_fee_payment(new_lead, 'initial_deposit', 300000, today - s.paid_ago, gen_random_uuid())",
    ]
    const at = order.map((part) => loop.indexOf(part))
    expect(at.every((index) => index > -1), JSON.stringify(at)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it("stamp nothing today: the newest step is yesterday's", () => {
    // A nightly reset moves dates by whole days at 03:00, so a time later
    // today would be in the future until that hour came round.
    expect(spec).toMatch(/when 'registered' then 1\n\s+when 'fee_paid' then 1\n\s+when 'result_unsent' then 1 \+ sh\.k % 3/)
  })
})

// The 2027 admission season (owner, 2026-12-03): 456 applicants for 2027,
// "applications and interviews in every state. I don't want a state that's
// not demoable."
describe("the 2027 season", () => {
  const specStart = code.indexOf("create temp table demo_season on commit drop")
  const spec = code.slice(specStart, code.indexOf("planned as (", specStart))
  const plans = [...spec.matchAll(/^\s*\(\s*\d+, '([a-z_]+)',\s+(\d+),\s+(\d+)\),?$/gm)].map((row) => ({
    plan: row[1],
    howMany: Number(row[2]),
    walkIns: Number(row[3]),
  }))
  const total = (list: { howMany: number }[]) => list.reduce((sum, p) => sum + p.howMany, 0)
  const newAgents = [...code.matchAll(/^\s*\(\s*\d+, '([A-Z]{3}-\d{3})', '([A-Z' -]+)',\s+(\d+)\),?$/gm)].map((row) => ({
    code: row[1],
    name: row[2],
    students: Number(row[3]),
  }))
  const promoCodes = [...code.matchAll(/^\s*\(\d, '([A-Z0-9-]+)',\s+'[^']*(?:''[^']*)*',\s+(\d+), date '(\d{4}-\d\d-\d\d)'\)/gm)].map((row) => ({
    code: row[1],
    amount: Number(row[2]),
    madeOn: row[3],
  }))
  const loopStart = code.indexOf("select m.id into admissions_staff from public.staff_members m where m.user_id = admissions_user;")
  const loop = code.slice(loopStart, code.indexOf("perform public.delete_stream(a_stream.id);", loopStart))

  it("makes 456 applicants for 2027 with the agents' 48 and the 48 waiting", () => {
    expect(total(plans)).toBe(360)
    expect(students.filter((s) => s.year === 2027)).toHaveLength(48)
    expect(code).toContain("select count(*) from demo_season) <> 360")
  })

  it("splits them as the owner asked: agents most, Promo codes nearly as many, the form with no code fewer, walk-ins fewest", () => {
    const walkIns = plans.reduce((sum, p) => sum + p.walkIns, 0)
    expect(walkIns).toBe(46)
    expect(newAgents.reduce((sum, a) => sum + a.students, 0)).toBe(122)
    expect(code).toContain("(select count(*) from demo_season_people where source = 'promo') <> 150")
    // Agents 122 + the 48 on ZUBERI's and ADAM's codes; the form 42 + the 48 waiting.
    const agentsAll = 122 + 48
    const formAll = 360 - 122 - 150 - walkIns + 48
    expect(agentsAll).toBeGreaterThan(150)
    expect(150).toBeGreaterThan(formAll)
    expect(formAll).toBeGreaterThan(walkIns)
  })

  it("covers every state with at least five, a state with no action aside", () => {
    // Steps the app offers next (lib/lead-next-step.ts) and the closed ones.
    for (const plan of [
      "applied", "visited", "registered", "fee_paid", "result_fee_unpaid", "result_unsent", "corrected", "conditional",
      "agreement_signed", "passed", "failed", "failed_follow_up", "follow_up_today", "follow_up_overdue", "deposit",
      "first_instalment", "enrolled", "declined_elsewhere", "declined_changed_plans", "declined_fees", "declined_payment",
      "declined_no_seat", "declined_failed", "declined_unreachable", "declined_school", "declined_other",
      "reopening_pending", "inactive", "archived", "reopened", "reopened_retake",
    ]) {
      const found = plans.find((p) => p.plan === plan)
      expect(found?.howMany, plan).toBeGreaterThanOrEqual(5)
    }
    expect(plans).toHaveLength(31)
  })

  it("adds 25 Approved agents with three names in capitals and no mobile or email, from one import", () => {
    expect(newAgents).toHaveLength(25)
    expect(new Set(newAgents.map((a) => a.code)).size).toBe(25)
    for (const agent of newAgents) {
      expect(agent.code).toMatch(AGENT_CODE_PATTERN)
      expect(agents).not.toContain(agent.code)
      expect(agent.name.split(" "), agent.name).toHaveLength(3)
    }
    expect(code).toContain("'phone', null, 'whatsapp', null, 'email', null) order by g.place)")
    expect(code).toContain("'Mawakala 2027.xlsx', jsonb_array_length(import_rows),")
  })

  it("adds four Promo codes with believable amounts, AS-135 left at 20,000", () => {
    expect(promoCodes.map((p) => p.code)).toEqual(["KARIBU27", "SABASABA", "WAZAZI", "RAFIKI"])
    for (const promo of promoCodes) {
      expect(promo.amount % 5000, promo.code).toBe(0)
      expect(promo.amount, promo.code).toBeGreaterThanOrEqual(10000)
      expect(promo.amount, promo.code).toBeLessThanOrEqual(25000)
      expect(promo.madeOn >= "2026-06-01", promo.code).toBe(true)
    }
    expect(code).toContain("perform public.create_promo_code(promo_spec.code_name, promo_spec.code, promo_spec.amount, null, null);")
    // A code takes nothing off an application sent before it was made (#471).
    expect(code).toContain("where c.made_on < today - q.applied_ago")
    // A code already there counts from its own day, which resets move on;
    // a Promo code that takes nothing off refuses the run.
    expect(code).toContain("(select (p.created_at at time zone 'Africa/Dar_es_Salaam')::date from public.promo_codes p where p.code = c.code),")
    expect(code).toContain("raise exception 'demo_promo_takes_nothing_off'")
  })

  it("carries form keys from 3001 and invented numbers the demo never texts", () => {
    expect(code).toContain("3000 + d.i as n,")
    expect(code).toContain("'+25570003' || lpad(d.i::text, 4, '0') as family_phone")
    expect(loop).toContain("form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;")
  })

  it("goes through the functions the app calls, never writing a status, payment or seat by hand", () => {
    for (const call of [
      "public.register_students(",
      "public.submit_admission_form_child(",
      "public.apply_form_discount_code(new_lead, s.code, 'form_v2')",
      "public.record_visit(new_lead, the_day)",
      "public.register_for_interview(new_lead)",
      "public.set_interview_fee_status(the_interview, 'Paid')",
      "public.record_interview_result(the_interview, the_day, s.result, s.score)",
      "public.release_result(the_interview, 'sms')",
      "public.record_interview_result(the_interview, the_day, s.corrected_result, s.corrected_score)",
      "public.mark_agreement_signed(the_interview)",
      "public.record_school_fee_payment(",
      "public.request_discount(",
      "public.decline_lead(new_lead, s.decline_reason, s.decline_note)",
      "public.raise_reopening_request(new_lead,",
      "public.approve_reopening_request(the_request,",
      "public.mark_lead(new_lead, s.closure_mark, s.closure_reason, null)",
      "public.schedule_follow_up(new_lead, today + s.follow_up_in,",
      "public.record_follow_up(",
      "public.record_re_application(new_lead,",
      "public.assign_applicant(new_lead, assignee_staff)",
    ]) {
      expect(loop, call).toContain(call)
    }
    // No seat available is only the Manager's to choose.
    expect(loop).toContain("case when s.decline_reason = 'No seat available' then manager_user else admissions_user end")
    // Every student ends where its plan says, or the run is refused.
    expect(loop).toContain("raise exception 'demo_student_not_as_planned'")
  })

  it("checks before writing that every step follows the one before it and nothing happens today", () => {
    expect(code).toContain("using detail = 'The 2027 season does not add up, or a step comes before the one it follows.';")
    expect(code).toContain("or q.declined_ago < 1")
    // Payments only once the 2027 Fee schedule was made.
    expect(code).toContain("or greatest(q.deposit_ago, q.full_ago) > today - date '2026-08-18'")
  })

  // A follow-up can only be planned for today or later, so an overdue one is
  // built `shift` days later and the whole student moved back.
  it("builds an overdue follow-up on a later day and moves the student back", () => {
    expect(loop).toContain("if s.shift > 0 then\n            perform pg_temp.demo_shift_lead(new_lead, -s.shift);")
  })

  it("stops between students once the run's time is spent, and counts what is left before saying DONE", () => {
    expect(loop).toMatch(/if clock_timestamp\(\) - run_start > time_budget then\s+exit;/)
    expect(code).toContain("case when school_left = 0 and season_left = 0 then 'DONE' else 'NOT FINISHED, run it again' end")
  })
})

describe("the Promo code AS-135", () => {
  it("takes 20,000 off, made by the Manager only when it isn't there", () => {
    expect(code).toContain("if not exists (select 1 from public.promo_codes p where p.code = 'AS-135') then")
    expect(code).toContain("perform public.create_promo_code('AS-135 parents', 'AS-135', 20000, null, null);")
  })
})

describe("the helpers that write dates", () => {
  const helper = (name: string) => {
    const start = code.indexOf(`create or replace function pg_temp.${name}(`)
    return code.slice(start, code.indexOf("$f$;", start))
  }

  // A time more than a minute later is someone's deadline, such as a
  // confirmation number's expiry (ten minutes or more).
  it("stamp only times written between the run's start and now", () => {
    const stamp = helper("demo_stamp")
    const reading = "until_now := clock_timestamp() + interval '1 minute';"
    // Read after the seats are given, so what that writes is stamped as well.
    expect(stamp.indexOf(reading)).toBeGreaterThan(stamp.indexOf("perform public.flush_seat_queue();"))
    expect(stamp.indexOf(reading)).toBeLessThan(stamp.indexOf("set local session_replication_role = replica;"))
    expect(stamp).toContain("case when %1$I >= $4 and %1$I <= $3 then $2 + (%1$I - $1) else %1$I end")
    expect(stamp).toContain("(%1$I >= $4 and %1$I <= $3)")
    expect(stamp).toContain("execute stamp_sql using run_start, happened, until_now, run_start - interval '1 second';")
  })

  // The database's clock can step back a few milliseconds (Docker under
  // Windows). A window read exactly missed an interview registered just
  // before a step: its registration kept today, and recording its result
  // failed with date_before_registration.
  it("read the window a second wider before the run and a minute past the clock, in the stamp and the check alike", () => {
    expect(helper("demo_check_stamped")).toContain("until_now timestamptz := clock_timestamp() + interval '1 minute';")
    expect(helper("demo_check_stamped")).toContain("using run_start - interval '1 second', until_now;")
    // Nothing the app writes falls due sooner than ten minutes away.
    const migrations = join(root, "supabase", "migrations")
    for (const file of readdirSync(migrations)) {
      const text = readFileSync(join(migrations, file), "utf8")
      const clock = String.raw`(?:clock_timestamp\(\)|now\(\)|statement_timestamp\(\)|transaction_timestamp\(\)|current_timestamp|localtimestamp)`
      const later = new RegExp(String.raw`${clock}\s*\+\s*(?:interval\s*'(\d+)\s*(sec|second|min|minute)s?'|'(\d+)\s*(sec|second|min|minute)s?'::interval|make_interval\(\s*(secs|mins)\s*=>\s*(\d+))`, "gi")
      for (const due of text.matchAll(later)) {
        const amount = Number(due[1] ?? due[3] ?? due[6])
        const unit = (due[2] ?? due[4] ?? due[5]).toLowerCase()
        const seconds = amount * (unit.startsWith("min") ? 60 : 1)
        expect(seconds, `${file}: ${due[0]}`).toBeGreaterThanOrEqual(600)
      }
    }
  })

  // Only tables written since the last stamp are read; the counts the stamp
  // leaves include its own updates.
  it("read only the tables this run has written since the last stamp", () => {
    const stamp = helper("demo_stamp")
    expect(stamp).toContain("from pg_stat_xact_user_tables s")
    expect(stamp).toContain("and s.n_tup_ins + s.n_tup_upd > coalesce(w.writes, 0)")
    expect(stamp.lastIndexOf("on conflict (relid) do update set writes = excluded.writes;")).toBeGreaterThan(
      stamp.indexOf("set local session_replication_role = origin;"),
    )
  })

  // The safety net for a table the counts miss: the whole run is refused.
  it("refuse the run when any time it wrote is still its own", () => {
    const check = helper("demo_check_stamped")
    expect(check).toContain("raise exception 'demo_time_not_stamped'")
    expect(code.indexOf("perform pg_temp.demo_check_stamped(now());")).toBeGreaterThan(code.indexOf("$demo$;"))
  })

  it("stamp a block at a fixed time only when it wrote something", () => {
    const stamps = [...code.matchAll(/^( *)perform pg_temp\.demo_stamp\(run_start, (timestamptz '[^']+'|year_spec\.set_up_at)\);$/gm)]
    expect(stamps).toHaveLength(8)
    for (const stamp of stamps) {
      const before = code.slice(0, stamp.index).trimEnd().split("\n").at(-1)?.trim()
      expect(before === "if wrote then" || /^if pg_temp\.demo_shape_2026\(.*\) then$/.test(before ?? ""), before).toBe(true)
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
