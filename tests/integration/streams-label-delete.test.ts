import type { Client } from "pg"
import { describe, expect, onTestFinished, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { actAsStaff, asSystem, inRolledBackTransaction } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"
import { asOwner, child, holder, named, open, refusal, removeStreams, streamYears } from "../support/streams"

// An optional label and deleting an empty stream (owner 2026-11-26,
// prototype 7p183225JMd529T29EHJBp v1): "no label" counts as a label in the
// label rule, and delete_stream removes a stream nobody is placed in.

const yearAndClasses = streamYears()

type Row = { id: string; label: string | null; position: number }

async function streamsOf(sql: Client, year: number, className: string): Promise<Row[]> {
  const { rows } = await sql.query<Row>("select id, label, position from public.streams where enrollment_year = $1 and class_name = $2 order by position", [
    year,
    className,
  ])
  return rows
}

describe("delete_stream", () => {
  test("refuses a stream with a child in it, and deletes an empty one: the streams after it move up", async () => {
    const {
      year,
      classes: [c],
    } = await yearAndClasses(1)
    const child = await holder(year, c, "Boy", 9)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "", "Mixed", 1)
      const b = await open(sql, year, c, "B", "Mixed", 5)
      const cc = await open(sql, year, c, "C", "Mixed", 5)
      expect(await refusal(sql, "select public.delete_stream($1)", [a.id])).toBe("not_empty")
      const { rows: opened } = await sql.query<{ at: string }>("select to_jsonb(s) ->> 'opened_at' as at from public.streams s where s.id = $1", [b.id])

      const { rows } = await sql.query<{ d: { id: string; label: string } }>("select public.delete_stream($1) as d", [b.id])
      expect(rows[0].d).toMatchObject({ id: b.id, label: "B" })
      await asOwner(sql)
      expect(await streamsOf(sql, year, c)).toEqual([
        { id: a.id, label: null, position: 1 },
        { id: cc.id, label: "C", position: 2 },
      ])
      const { rows: sits } = await sql.query<{ stream_id: string }>("select stream_id from public.seat_placements where lead_id = $1", [child])
      expect(sits[0].stream_id).toBe(a.id)

      // The audit log keeps its last row, so a child's history can name it.
      const { rows: logged } = await sql.query<{
        action: string
        actor_staff_id: string
      }>("select action, actor_staff_id from public.audit_log where table_name = 'streams' and row_id = $1 and action = 'delete'", [b.id])
      expect(logged).toEqual([{ action: "delete", actor_staff_id: MANAGER.id }])
      await actAsStaff(sql, MANAGER.id)
      const { rows: names } = await sql.query<{ n: unknown }>("select public.deleted_stream_names($1) as n", [[b.id, a.id]])
      expect(opened[0].at).toEqual(expect.any(String))
      expect(names[0].n).toEqual([{ id: b.id, class_name: c, label: "B", takes: "Mixed", opened_at: opened[0].at }])

      // Deleted twice: gone.
      expect(await refusal(sql, "select public.delete_stream($1)", [b.id])).toBe("not_found")
    })
  })

  // A payment holds its child and then waits for the seat lock. Letting go of
  // a request audits a row naming its child, so delete_stream never waits for
  // that child, or the two would deadlock.
  test("refuses as busy, without waiting, while a child of a request it answered is held", async () => {
    const {
      year,
      classes: [c],
    } = await yearAndClasses(1)
    const kid = await child(year, c, "Boy")
    // Committed: a request written in the delete's own transaction would hold
    // its child until that transaction ends.
    onTestFinished(() => removeStreams([year]))
    const a = await asSystem(async (sql) => {
      await actAsStaff(sql, MANAGER.id)
      const opened = await open(sql, year, c, "", "Mixed", 5)
      await asOwner(sql)
      await sql.query(
        "insert into public.stream_requests (enrollment_year, class_name, lead_id, requested_by, resolved_at, resolved_by_stream_id) values ($1, $2, $3, $4, now(), $5)",
        [year, c, kid, MANAGER.id, opened.id],
      )
      return opened
    })
    await inRolledBackTransaction(async (pay) => {
      await pay.query("select 1 from public.leads where id = $1 for update", [kid])
      await inRolledBackTransaction(async (del) => {
        await named(del)
        // A wait would run out here and read as a lock timeout, not busy.
        await del.query("set local lock_timeout = '2s'")
        expect(await refusal(del, "select public.delete_stream($1)", [a.id])).toBe("busy")
      })
    })
    // Free again, it deletes.
    await inRolledBackTransaction(async (del) => {
      await named(del)
      await del.query("select public.delete_stream($1)", [a.id])
      await asOwner(del)
      expect(await streamsOf(del, year, c)).toEqual([])
    })
  })

  test("only staff who may manage academic years delete a stream; a plain delete is still refused", async () => {
    const {
      year,
      classes: [c],
    } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "", "Mixed", 5)
      await asOwner(sql)
      expect(await refusal(sql, "delete from public.streams where id = $1", [a.id])).toBe("delete_refused")
      await actAsStaff(sql, ADMISSIONS.id)
      expect(await refusal(sql, "select public.delete_stream($1)", [a.id])).toBe("not_permitted")
    })
  })
})
