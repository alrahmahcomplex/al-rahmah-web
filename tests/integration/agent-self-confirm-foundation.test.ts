import { randomInt } from "node:crypto"

import { afterAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { sendSms, type SmsSender } from "@/lib/services/sms"

import { inRolledBackTransaction, secretClient } from "../support/db"

// Agent self-confirm, slice 1 (#503): the switch, the owner's name rule and
// the SMS budget and limits. SQL as the database owner for the functions no
// API role may call; the secret key for reserve_sms, record_sms and sendSms.

async function owner<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

// The SMS rows this file commits, removed at the end so reruns on the same
// day never fill the budget.
const mobilesUsed: string[] = []
function mobile(): string {
  const m = `+2557${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
  mobilesUsed.push(m)
  return m
}
afterAll(async () => {
  const { Client: PgClient } = await import("pg")
  const sql = new PgClient({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  try {
    await sql.query("delete from public.sms_sends where to_phone = any($1)", [mobilesUsed])
  } finally {
    await sql.end()
  }
})

describe("the SMS budget and limits", () => {
  function sender(log: string[] = []): SmsSender {
    return async (to, message) => {
      log.push(`${to}: ${message}`)
      return { ok: true, data: { requestId: `req-${log.length}` } }
    }
  }

  async function sends(to: string) {
    return owner<{ kind: string; result: string; provider_request_id: string | null; error_code: string | null }>(
      "select kind, result, provider_request_id, error_code from public.sms_sends where to_phone = $1 order by created_at",
      [to],
    )
  }

  test("a mobile gets at most 3 confirmation numbers an hour, but the courtesy SMS still goes", async () => {
    const to = mobile()
    const log: string[] = []
    for (const kind of ["self_confirm", "reset", "self_confirm"] as const) {
      expect((await sendSms(secretClient(), sender(log), { kind, to, message: "x" })).ok).toBe(true)
    }
    expect(await sendSms(secretClient(), sender(log), { kind: "reset", to, message: "x" })).toEqual({
      ok: false,
      error: { kind: "mobile-limited" },
    })
    expect((await sendSms(secretClient(), sender(log), { kind: "courtesy", to, message: "x" })).ok).toBe(true)
    expect(log).toHaveLength(4)
    expect((await sends(to)).map((s) => s.result)).toEqual(["sent", "sent", "sent", "mobile_limited", "sent"])
  })

  test("a mobile gets at most 5 confirmation numbers a day, even spread over hours", async () => {
    // Rolled back each time. reserve_sms counts by the Tanzanian day at the
    // moment it runs, so a run that crosses midnight is run again.
    const tanzanianDay = "select (clock_timestamp() at time zone 'Africa/Dar_es_Salaam')::date::text as day"
    for (let attempt = 1; ; attempt += 1) {
      const { outcomes, sameDay } = await inRolledBackTransaction(async (sql) => {
        await sql.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`)
        const before = (await sql.query<{ day: string }>(tanzanianDay)).rows[0].day
        // Today's sends, all more than an hour old, so only the day's limit
        // can refuse: five for one mobile, four for another.
        const [full, room] = [mobile(), mobile()]
        for (const [to, count] of [[full, 5], [room, 4]] as const) {
          await sql.query(
            `insert into public.sms_sends (kind, to_phone, tz_day, result, created_at, finished_at)
             select 'self_confirm', $1, $3::date, 'sent', clock_timestamp() - interval '2 hours', clock_timestamp()
             from generate_series(1, $2)`,
            [to, count, before],
          )
        }
        const reserve = async (kind: string, to: string) =>
          (await sql.query<{ r: { outcome: string } }>("select public.reserve_sms($1, $2) as r", [kind, to])).rows[0].r.outcome
        const outcomes = [
          await reserve("self_confirm", full),
          await reserve("courtesy", full),
          await reserve("reset", room),
          await reserve("reset", room),
        ]
        const after = (await sql.query<{ day: string }>(tanzanianDay)).rows[0].day
        return { outcomes, sameDay: before === after }
      })
      if (!sameDay && attempt < 3) continue
      expect(outcomes).toEqual(["mobile_limited", "reserved", "reserved", "mobile_limited"])
      break
    }
  })

  test("reservations for one mobile at once never pass its limit", async () => {
    const to = mobile()
    for (let i = 0; i < 2; i += 1) expect((await sendSms(secretClient(), sender(), { kind: "self_confirm", to, message: "x" })).ok).toBe(true)
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => secretClient().rpc("reserve_sms", { kind: "self_confirm", to_phone: to })),
    )
    const outcomes = answers.map((a) => (a.data as { outcome: string }).outcome)
    expect(outcomes.filter((o) => o === "reserved")).toHaveLength(1)
    expect(outcomes.filter((o) => o === "mobile_limited")).toHaveLength(3)
  })

  test("the day's budget, once spent, refuses every kind", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`)
      const { rows } = await sql.query<{ spent: number }>(
        `select count(*)::int as spent from public.sms_sends
         where tz_day = (now() at time zone 'Africa/Dar_es_Salaam')::date and result in ('reserved', 'sent', 'provider_error')`,
      )
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.sms_settings set daily_budget = $1", [rows[0].spent + 1])

      const reserve = async (kind: string) =>
        (await sql.query<{ r: { outcome: string } }>("select public.reserve_sms($1, $2) as r", [kind, mobile()])).rows[0].r.outcome
      expect(await reserve("self_confirm")).toBe("reserved")
      expect(await reserve("self_confirm")).toBe("budget_reached")
      expect(await reserve("courtesy")).toBe("budget_reached")
    })
  })

  test("record_sms records a reservation once", async () => {
    const reserved = await secretClient().rpc("reserve_sms", { kind: "courtesy", to_phone: mobile() })
    const sendId = (reserved.data as { send_id: string }).send_id
    expect((await secretClient().rpc("record_sms", { send_id: sendId, result: "sent", provider_request_id: "r1" })).error).toBeNull()
    const again = await secretClient().rpc("record_sms", { send_id: sendId, result: "provider_error", error_code: "x" })
    expect(again.error?.message).toBe("not_found")
  })
})
