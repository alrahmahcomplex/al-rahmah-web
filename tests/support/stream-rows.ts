import { Client } from "pg"

import { asSystem } from "./db"

// What the streams tests and the browser specs share, without the test
// runner: this file imports neither Vitest nor Playwright.

/**
 * The classes among `among` where nobody holds a seat in `year` yet. The
 * tests that share a claimed year commit seat holders in it, so a test that
 * counts seats takes its classes from these.
 */
export async function classesWithoutSeatHolders(year: number, among: string[]): Promise<string[]> {
  const { rows } = await asSystem((sql) =>
    sql.query<{ class_name: string }>("select distinct class_name::text from public.seat_holders($1)", [year]),
  )
  const taken = new Set(rows.map((r) => r.class_name))
  return among.filter((c) => !taken.has(c))
}

/**
 * Removes the streams a test committed in `years`, with their placements,
 * requests and queued retries, so a later test that claims one of the years
 * finds no seat limit there. Streams refuse deletes; the replica role skips
 * the refusal triggers for this one transaction, without altering a table.
 */
export async function removeStreams(years: number[]): Promise<void> {
  if (years.length === 0) return
  const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  try {
    await withSeatsHeld(sql, async () => {}, () => deleteStreams(sql, years))
  } finally {
    await sql.end()
  }
}

/**
 * Leaves `year` with no seat taken, for a test year being claimed: removes
 * its streams as removeStreams does, and declines every child who still
 * holds a seat there or has an open lost seat, the way a test that ends
 * declines its own (Declined children hold none). Runs on `sql`, outside any
 * transaction of its own. Only call it for a year nobody else uses: the
 * claim's lock says so.
 */
export async function clearSeats(sql: Client, year: number): Promise<void> {
  const { rows } = await sql.query<{ taken: boolean }>(
    `select exists (select 1 from public.seat_holders($1))
         or exists (select 1 from public.lost_seats l where l.enrollment_year = $1 and l.cleared_at is null)
         or exists (select 1 from public.streams s where s.enrollment_year = $1)
         or exists (select 1 from public.seat_placements p where p.waiting_year = $1)
         or exists (select 1 from public.stream_requests r where r.enrollment_year = $1)
         or exists (select 1 from public.seat_sync_queue q where q.retry and q.retry_year = $1) as taken`,
    [year],
  )
  // A year nothing took needs no seat lock, which a test may hold for long.
  if (!rows[0].taken) return
  let children: string[] = []
  await withSeatsHeld(
    sql,
    // Lead rows before the seat lock, as every writer takes them.
    async () => {
      const { rows } = await sql.query<{ id: string }>(
        `select l.id from public.leads l
         where l.status <> 'Declined'
           and l.id in (select h.lead_id from public.seat_holders($1) h
                        union
                        select ls.lead_id from public.lost_seats ls where ls.enrollment_year = $1 and ls.cleared_at is null)
         order by l.id
         for update of l`,
        [year],
      )
      children = rows.map((r) => r.id)
    },
    async () => {
      await deleteStreams(sql, [year])
      // As the decline triggers would, which are off: a declined child's lost
      // seat closes as `declined`.
      await sql.query(
        `update public.lost_seats s set cleared_at = now(), cleared_cause = 'declined'
         where s.cleared_at is null and (s.enrollment_year = $1 or s.lead_id = any ($2))`,
        [year, children],
      )
      await sql.query(
        "update public.leads l set status = 'Declined', declined_reason = 'Other', declined_explanation = 'Test year reused' where l.id = any ($1)",
        [children],
      )
    },
  )
}

// One transaction holding the seat lock, which every writer of seat rows
// holds, with the triggers off: streams refuse deletes, and a current
// student refuses a decline. `rowsFirst` takes row locks before the seat lock.
async function withSeatsHeld(sql: Client, rowsFirst: () => Promise<void>, work: () => Promise<void>): Promise<void> {
  try {
    await sql.query("begin")
    await rowsFirst()
    await sql.query("select public.seat_lock()")
    await sql.query("set local session_replication_role = replica")
    await work()
    await sql.query("commit")
  } catch (error) {
    await sql.query("rollback").catch(() => {})
    throw error
  }
}

// The replica role also switches off foreign keys, so what points at the
// streams lets go first, as delete_stream does.
async function deleteStreams(sql: Client, years: number[]): Promise<void> {
  const gone = "select s.id from public.streams s where s.enrollment_year = any ($1)"
  await sql.query(`delete from public.seat_placements p where p.waiting_year = any ($1) or p.stream_id in (${gone})`, [years])
  await sql.query("delete from public.seat_sync_queue q where q.retry and q.retry_year = any ($1)", [years])
  await sql.query("delete from public.stream_requests r where r.enrollment_year = any ($1)", [years])
  await sql.query(`update public.stream_requests r set resolved_by_stream_id = null where r.resolved_by_stream_id in (${gone})`, [years])
  await sql.query(`update public.lost_seats l set stream_id = null where l.stream_id in (${gone})`, [years])
  await sql.query(
    `update public.streams s set brought_up_from = null, updated_at = now()
     where s.brought_up_from in (${gone}) and s.enrollment_year <> all ($1)`,
    [years],
  )
  await sql.query("delete from public.streams s where s.enrollment_year = any ($1)", [years])
}
