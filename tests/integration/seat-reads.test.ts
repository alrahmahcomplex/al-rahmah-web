import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { type FixtureStaff } from "../support/fixtures"
import { asOwner, named, open, refusal, streamYears } from "../support/streams"

// Who keeps a seat, the seat reads (#590, slice C1d): stream_seats,
// year_streams, and year_seat_figures refuse staff who may not view payments.

const yearAndClasses = streamYears()

// Views seats and applicants' payments. Every role holds leads.view (#622), so it sees names.
let LEADS_VIEW: FixtureStaff
beforeAll(async () => {
  LEADS_VIEW = await createThrowawayStaff(["leads.view"])
})

async function as(sql: Client, staff: { id: string }) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
}

describe("stream_seats", () => {
  test("refuses staff who may not view payments, and anyone signed out", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 1)
      await as(sql, LEADS_VIEW)
      expect(await refusal(sql, "select * from public.stream_seats($1)", [a.id])).toBe("not_permitted")
      await asOwner(sql)
      await sql.query("set local role anon")
      expect(await refusal(sql, "select * from public.stream_seats($1)", [a.id])).toMatch(/not_permitted|permission denied/)
    })
  })
})

describe("year_streams and year_seat_figures", () => {
  test("refuse staff who may not view payments", async () => {
    const { year } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await as(sql, LEADS_VIEW)
      expect(await refusal(sql, "select public.year_streams($1)", [year])).toBe("not_permitted")
      expect(await refusal(sql, "select public.year_seat_figures($1)", [year])).toBe("not_permitted")
    })
  })
})
