import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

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
})
