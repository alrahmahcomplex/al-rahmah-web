import { readFileSync } from "node:fs"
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

describe("the staff menu's Reset demo", () => {
  const start = code.indexOf("create or replace function public.demo_reset_now(")
  const body = code.slice(start, code.indexOf("$f$;", start))

  it("checks the demo marker, then the permission, before it resets", () => {
    const begin = body.slice(body.indexOf("\nbegin\n")).trimStart()
    expect(
      begin.startsWith(
        "begin\n    perform demo_reset.guard();\n    if not public.has_permission('lifecycle.intervene') then\n        raise exception 'not_allowed'",
      ),
    ).toBe(true)
    expect(body.indexOf("return demo_reset.reset(")).toBeGreaterThan(body.indexOf("raise exception 'not_allowed'"))
  })

  it("runs as its owner with an empty search path, for signed-in people only", () => {
    expect(body).toContain("security definer\nset search_path = ''")
    expect(code).toContain("revoke all on function public.demo_reset_now() from public;")
    expect(code).toContain("revoke all on function public.demo_reset_now() from anon;")
    expect(code).toContain("grant execute on function public.demo_reset_now() to authenticated;")
    expect(code).not.toMatch(/grant [^;]*demo_reset_now\(\) to (anon|public)/)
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
    expect(kept).toContain("'record_delete_tables'")
  })

  it("keeps every staff login, removes logins made since, and puts the starting point's back in place", () => {
    // Only logins the copy doesn't hold go. The starting point's are updated
    // in place from the copy, so a password changed in a demo is undone and
    // their sessions survive.
    expect(reset).toMatch(
      /delete from auth\.users u\n\s+where not exists \(select 1 from demo_reset_copy\.auth_users s where s\.id = u\.id\)\n\s+and not demo_reset\.is_staff_login\(u\.id, u\.email\);/,
    )
    expect(reset).not.toMatch(/delete from auth\.users u\n\s+where not demo_reset\.is_staff_login/)
    expect(reset).toContain("update auth.users u set (%s) = (select %s from demo_reset_copy.auth_users s where s.id = u.id)")
    expect(reset).toContain("filter (where c.column_name <> 'id')")
    expect(reset).toContain("from demo_reset_copy.auth_users s where not exists (select 1 from auth.users u where u.id = s.id)")
  })
})

describe("start_over", () => {
  const startOver = fn("start_over")

  it("keeps the two demo agents and every staff login, and forgets the starting point", () => {
    expect(startOver).toContain("demo_agents constant text[] := array['ZHM-214', 'AAC-000'];")
    expect(startOver).toContain("where not demo_reset.is_staff_login(u.id, u.email)")
    expect(startOver).toContain("delete from demo_reset.starting_point;")
  })
})
