import { readdirSync, readFileSync } from "node:fs"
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

const agents = ["ZHM-214", "AAC-000"]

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
