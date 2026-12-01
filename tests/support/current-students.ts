import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"

// Current students for the tests (#581). The import that creates them comes
// in slice B1b; until then a test puts one on file the way the import will:
// as the database owner, on the import's path, then queues their seat.
// Made-up names only.

export type CurrentStudentInput = {
  gender?: "Boy" | "Girl" | null
  // The stream label in the file; null for none.
  label?: string | null
  dayOrBoarding?: "Day" | "Boarding"
  // The parent the file named, as a guardian contact; none by default.
  contactId?: string | null
  name?: string
}

/**
 * Puts a current student of `year` and `className` on file inside `sql`'s
 * transaction and queues their seat. Leaves `sql` acting as the database
 * owner with the system as the audit actor. flushSeats places them.
 */
export async function addCurrentStudent(sql: Client, year: number, className: string, input: CurrentStudentInput = {}): Promise<string> {
  await sql.query("reset role")
  await sql.query("select public.set_audit_actor('system')")
  const name = input.name ?? `CURRENT ${randomUUID().slice(0, 8).toUpperCase()} PUPIL`
  for (;;) {
    const number = `ADMSN-${String(randomInt(0, 100_000)).padStart(5, "0")}`
    await sql.query("savepoint add_current_student")
    try {
      await sql.query("select set_config('app.current_student_path', 'import', true)")
      const { rows } = await sql.query<{ id: string }>(
        `insert into public.leads (
             admission_number, student_name, class_name, enrollment_year, day_or_boarding, gender, status,
             current_student, moved_up_from_class, moved_up_from_label, imported_name_key, guardian_contact_id
         )
         select $1, $2, c.class, $4, $5, $6, 'Interviewed', true,
                -- The class below, as the import records it; the lowest class stands for itself here.
                coalesce((enum_range(null::public.lead_class))[array_position(enum_range(null::public.lead_class), c.class) - 1], c.class),
                $7, public.normalize_student_name($2), $8
         from (select $3::public.lead_class as class) c
         returning id`,
        [number, name, className, year, input.dayOrBoarding ?? "Day", input.gender ?? null, input.label ?? null, input.contactId ?? null],
      )
      await sql.query("select set_config('app.current_student_path', '', true)")
      await sql.query("select public.queue_seat_sync($1, 'current_student')", [rows[0].id])
      await sql.query("release savepoint add_current_student")
      return rows[0].id
    } catch (error) {
      await sql.query("rollback to savepoint add_current_student")
      const { code, constraint } = error as { code?: string; constraint?: string }
      // Another lead holds the number drawn: draw again.
      if (code !== "23505" || constraint !== "leads_admission_number_key") throw error
    }
  }
}

/** Runs the seat sync now, as the commit would. Leaves `sql` acting as the database owner. */
export async function flushSeats(sql: Client): Promise<void> {
  await sql.query("reset role")
  await sql.query("select public.flush_seat_queue()")
}
