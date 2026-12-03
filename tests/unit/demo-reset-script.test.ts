import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

// scripts/demo-site/demo-reset.sql installs the demo's reset
// (docs/agents/hosted-services.md, "Demo sites"). It runs by hand on the demo
// Supabase project only, so no database test covers it; it was tested by
// hand on local Supabase. These checks hold the parts a careless edit would
// break: where it lives, its guards, what a reset keeps, and the nightly job.

const root = join(__dirname, "..", "..")
const sql = readFileSync(join(root, "scripts", "demo-site", "demo-reset.sql"), "utf8").replaceAll("\r\n", "\n")
const code = sql
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n")

const fn = (name: string) => {
  const start = code.indexOf(`create or replace function demo_reset.${name}(`)
  expect(start, name).toBeGreaterThan(-1)
  return code.slice(start, code.indexOf("$f$;", start))
}

describe("where the reset lives", () => {
  it("is not a migration or a seed, and neither knows its schemas", () => {
    for (const folder of ["migrations", "seeds"]) {
      for (const file of readdirSync(join(root, "supabase", folder))) {
        const text = readFileSync(join(root, "supabase", folder, file), "utf8")
        expect(text, file).not.toContain("demo_reset")
      }
    }
  })

  it("makes nothing in public: only its own two schemas, which no role but the owner may use", () => {
    expect(code).not.toMatch(/create (or replace )?(function|table|view|schema) (if not exists )?public\./)
    for (const made of code.matchAll(/create (?:or replace )?(?:function|table) (?:if not exists )?([a-z_]+)\./g)) {
      expect(["demo_reset", "demo_reset_copy"], made[0]).toContain(made[1])
    }
    expect(code).toContain("revoke all on schema demo_reset, demo_reset_copy from public;")
    expect(code).toContain("revoke all on all functions in schema demo_reset from public;")
  })
})

describe("the guards", () => {
  it("refuse to install anywhere without the demo project's marker, before anything is made", () => {
    const install = code.slice(0, code.indexOf("$guard$;"))
    expect(install).toContain("marker is distinct from 'demo-site:' || demo_ref")
    expect(install).toContain("demo_ref constant text := 'biyqegkbqjpvyrxkhvpb';")
    expect(code.indexOf("create schema")).toBeGreaterThan(code.indexOf("$guard$;"))
  })

  it("run first in every function that changes anything", () => {
    const guard = fn("guard")
    expect(guard).toContain("marker is null or marker not like 'demo-site:%'")
    expect(guard).toContain("marker <> 'demo-site:' || demo_ref")
    for (const name of ["save_starting_point", "reset", "start_over"]) {
      const body = fn(name)
      const begin = body.indexOf("\nbegin\n")
      expect(body.slice(begin).trimStart().startsWith("begin\n    perform demo_reset.guard();"), name).toBe(true)
    }
  })
})

describe("a reset", () => {
  const reset = fn("reset")

  it("never touches staff, their roles and requests, or what only migrations write", () => {
    const kept = fn("kept_tables")
    for (const table of ["staff_members", "roles", "role_managed_roles", "access_requests", "permissions", "audit_scopes", "audit_action_kinds"]) {
      expect(kept).toContain(`'${table}'`)
    }
    expect(fn("save_starting_point")).toContain("and not (c.relname = any (demo_reset.kept_tables()))")
    expect(reset).toContain("if emptied && demo_reset.kept_tables() then")
  })

  it("keeps every staff login, and puts every other login back as the starting point held it", () => {
    // Every login but the staff's goes, then the starting point's come back
    // from the copy, so a password changed in a demo is undone too.
    expect(reset).toMatch(/delete from auth\.users u\n\s+where not demo_reset\.is_staff_login\(u\.id, u\.email\);/)
    expect(reset).toContain("from demo_reset_copy.auth_users s where not exists (select 1 from auth.users u where u.id = s.id)")
    expect(reset.indexOf("where not demo_reset.is_staff_login(u.id, u.email);")).toBeLessThan(
      reset.indexOf("insert into auth.users"),
    )
  })

  it("runs the school's own nightly jobs again on the data it puts back", () => {
    const enrol = reset.indexOf("perform public.enrol_on_academic_year_start_daily();")
    expect(enrol).toBeGreaterThan(reset.indexOf("broken := demo_reset.broken_links();"))
    expect(reset.indexOf("perform public.run_seat_retries();")).toBeGreaterThan(enrol)
  })

  it("moves dates by whole days, but not the school calendar", () => {
    expect(reset).toContain("days := greatest(public.tanzania_today() - point.saved_on, 0);")
    expect(reset).toContain("using days, make_interval(days => days);")
    const calendar = fn("calendar_columns")
    for (const column of ["fee_schedules.academic_year_start", "fee_schedules.first_due", "fee_schedules.second_due", "fee_schedules.third_due", "promo_codes.ends_on"]) {
      expect(calendar).toContain(`'${column}'`)
    }
  })

  it("saves one moment of the demo: no write lands while the tables are copied", () => {
    const save = fn("save_starting_point")
    expect(save).toContain("' in share mode'")
    expect(save.indexOf("' in share mode'")).toBeLessThan(save.indexOf("create table demo_reset_copy.%I as table public.%I"))
  })

  it("runs one at a time and keeps nothing when a link between rows breaks", () => {
    for (const name of ["save_starting_point", "reset", "start_over"]) {
      expect(fn(name), name).toContain("pg_try_advisory_xact_lock(hashtext('demo_reset.reset'))")
    }
    expect(reset.indexOf("broken := demo_reset.broken_links();")).toBeGreaterThan(reset.lastIndexOf("set local session_replication_role = origin;"))
    expect(reset).toContain("raise exception 'reset_broke_links'")
  })

  it("switches triggers back on before it checks the links", () => {
    const off = [...reset.matchAll(/set local session_replication_role = (replica|origin);/g)].map((m) => m[1])
    expect(off.at(-1)).toBe("origin")
  })
})

describe("start_over", () => {
  const startOver = fn("start_over")

  it("stops on a table it doesn't know", () => {
    expect(startOver).toContain("raise exception 'start_over_unclassified_table'")
  })

  it("keeps the two demo agents and every staff login, and forgets the starting point", () => {
    expect(startOver).toContain("demo_agents constant text[] := array['ZHM-214', 'AAC-000'];")
    expect(startOver).toContain("where not demo_reset.is_staff_login(u.id, u.email)")
    expect(startOver).toContain("delete from demo_reset.starting_point;")
  })
})

describe("the nightly job", () => {
  it("runs at 00:00 UTC, 03:00 in Tanzania, and replaces itself when run again", () => {
    expect(code).toContain("perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'demo-reset';")
    expect(code).toContain("perform cron.schedule('demo-reset', '0 0 * * *', $job$select demo_reset.reset('nightly')$job$);")
  })
})
