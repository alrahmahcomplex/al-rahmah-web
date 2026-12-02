import { readFileSync } from "node:fs"
import path from "node:path"

import type { Client } from "pg"

// The seat reads as they were before 20270225100100_fast_seat_reads, made
// again in the session's temporary schema (pg_temp) from the merged
// migrations that last defined them, so a test can compare the old answers
// with the new on the same rows. Merged migrations never change, so these
// copies stay what production ran. Each copy keeps its name, in pg_temp, and
// calls the other copies; everything else it calls is public's. Call them
// qualified (`pg_temp.year_streams($1)`) as the database owner, with the
// staff member's claims set (actAsStaff, then `reset role`).

const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations")

const COPIED = [
  "class_seat_holders",
  "seat_holders",
  "free_seats_after_waiting",
  "stream_fit",
  "orange_seats",
  "stream_seats",
  "year_streams",
  "year_seat_figures",
] as const

// Where each function was last defined before 20270225100100. A file may
// define one twice (two overloads); every definition in it is taken.
const SOURCES: Record<(typeof COPIED)[number], string> = {
  class_seat_holders: "20270220100100_seat_claim.sql",
  seat_holders: "20270220100100_seat_claim.sql",
  free_seats_after_waiting: "20270220100100_seat_claim.sql",
  stream_fit: "20270212100100_current_students.sql",
  orange_seats: "20270217100100_seat_calls.sql",
  stream_seats: "20270222100100_seat_reads.sql",
  year_streams: "20270222100100_seat_reads.sql",
  year_seat_figures: "20270222100100_seat_reads.sql",
}

// Every `create [or replace] function public.<name>(` statement in `text`,
// through the end of its dollar-quoted body and the semicolon after it.
function definitions(text: string, name: string): string[] {
  const found: string[] = []
  const start = new RegExp(`create (?:or replace )?function public\\.${name}\\(`, "g")
  for (const match of text.matchAll(start)) {
    const from = match.index
    const rest = text.slice(from)
    const opening = /\bas (\$[a-z]*\$)/.exec(rest)
    if (!opening) throw new Error(`No body for ${name}`)
    const tag = opening[1]
    const close = rest.indexOf(tag, opening.index + opening[0].length)
    const end = rest.indexOf(";", close + tag.length)
    found.push(rest.slice(0, end + 1))
  }
  if (found.length === 0) throw new Error(`No definition of ${name}`)
  return found
}

function inTemporarySchema(definition: string): string {
  let sql = definition.replace(/create (?:or replace )?function public\./, "create function pg_temp.")
  for (const name of COPIED) sql = sql.replace(new RegExp(`public\\.${name}\\(`, "g"), `pg_temp.${name}(`)
  return sql
}

/** The statements that make the copies, in an order where each finds the ones it calls. */
export function seatReadsBefore(): string[] {
  const files = new Map<string, string>()
  const read = (file: string) => {
    if (!files.has(file)) files.set(file, readFileSync(path.join(MIGRATIONS, file), "utf8"))
    return files.get(file)!
  }
  return COPIED.flatMap((name) => definitions(read(SOURCES[name]), name).map(inTemporarySchema))
}

/** Makes the copies in `sql`'s session, as the database owner. */
export async function installSeatReadsBefore(sql: Client): Promise<void> {
  await sql.query("reset role")
  // SQL function bodies are checked on creation; the copies they call come first.
  await sql.query("set local check_function_bodies = off")
  for (const statement of seatReadsBefore()) await sql.query(statement)
  await sql.query("set local check_function_bodies = on")
}
