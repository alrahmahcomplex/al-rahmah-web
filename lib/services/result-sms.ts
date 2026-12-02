import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { normalizeTanzanianMobile } from "@/lib/phone"

import type { Result } from "./result"
import { prepareResultSms, type ReleaseBlocker, type ResultSms } from "./result-release"
import { deliverReserved, MAX_PARTS, smsParts, type SmsSender } from "./sms"

// Interview results by SMS through Beem (owner request 2026-11-28, prototype
// KA76QVeYBjdbNQn6RD63t9, decision 3 A, approved 2026-12-02). "Send result by
// SMS" sends the result's SMS from the app, where staff used to copy the text
// and send it from the office phone.
//
// The staff member's own session takes the SMS's place in the day's budget
// (reserve_result_sms checks results.send and the whole release gate again),
// Beem sends it, then the secret key records how it went (record_sms). Only
// an SMS Beem accepted is a release; one that didn't go records a note in the
// student's history and no release.

export type ResultSmsRefusal =
  | "forbidden"
  | "not-found"
  // The school split (ADR 0011): a student in a school the caller may not see.
  | "no_access"
  | "unavailable"
  | Exclude<ReleaseBlocker, "no_interview">
  | "not_current"
  | "sent_meanwhile"
  // The result or score changed since the page built the message.
  | "changed"
  // The direct phone changed since the page showed it.
  | "phone_changed"
  // Sending many from the Interviews list: already sent, and not changed since.
  | "already_sent"
  // Another send of this result is waiting on Beem.
  | "sending_now"
  // The direct phone isn't a Tanzanian mobile, so the text is copied instead.
  | "no_sms_number"
  // The names make the SMS longer than MAX_PARTS, or need a costlier encoding.
  | "too_long"
  // Beem didn't take it. Nothing was released.
  | "not_sent"

export type ResultSmsError = { code: ResultSmsRefusal } | { code: "budget_reached"; dailyBudget: number }

export type SentResultSms = { phone: string }

const REFUSALS: ReadonlySet<string> = new Set<ResultSmsRefusal>([
  "lead_closed",
  "not_current",
  "no_result",
  "not_paid",
  "sent_meanwhile",
  "changed",
  "phone_changed",
  "already_sent",
  "sending_now",
  "no_sms_number",
])

export type ResultSmsBudget = { dailyBudget: number; leftToday: number }

// The day's SMS budget and what is left of it today, for the confirmation
// before sending many results. Needs results.send.
export async function getResultSmsBudget(staff: SupabaseClient): Promise<Result<ResultSmsBudget, "forbidden" | "unavailable">> {
  const { data, error } = await staff.rpc("result_sms_budget")
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not read the SMS budget", error)
    return { ok: false, error: "unavailable" }
  }
  const row = data as { daily_budget: number; left_today: number }
  return { ok: true, data: { dailyBudget: row.daily_budget, leftToday: row.left_today } }
}

type Reservation =
  | { outcome: "reserved"; send_id: string; phone: string; daily_budget: number; left_today: number }
  | { outcome: "budget_reached"; daily_budget: number }

// Sends the lead's current result by SMS through Beem. `staff` is the sending
// staff member's session; `secret` holds the secret key and records the send.
// seenReleases is how many releases the sending page showed, as for the other
// channels; null (sending many from the Interviews list) takes only a result
// that is ready to send: never sent, or changed since.
//
// shown is what the sending page showed: the SMS itself and the mobile it
// goes to (+255…) on the student's record, or the result and score on the
// Interviews list. When the message built now differs (a corrected score, an
// edited name), or the phone was changed, nothing is sent, so a family never
// gets a text staff didn't see, and no text goes to a number staff didn't see.
export type ShownResult = { text: string; phone: string } | Pick<ResultSms, "result" | "score">

export async function sendResultSms(
  staff: SupabaseClient,
  secret: SupabaseClient,
  send: SmsSender,
  {
    leadId,
    interviewId,
    seenReleases,
    shown,
    officePhone,
  }: { leadId: string; interviewId: string; seenReleases: number | null; shown: ShownResult; officePhone: string },
): Promise<Result<SentResultSms, ResultSmsError>> {
  const prepared = await prepareResultSms(staff, leadId, { officePhone })
  if (!prepared.ok) {
    return { ok: false, error: { code: prepared.error === "no_interview" ? "not_current" : prepared.error } }
  }
  const sms = prepared.data
  if (sms.interviewId !== interviewId) return { ok: false, error: { code: "not_current" } }
  const same = "text" in shown ? shown.text === sms.text : shown.result === sms.result && Number(shown.score) === Number(sms.score)
  if (!same) return { ok: false, error: { code: "changed" } }
  const expectedPhone = "text" in shown ? shown.phone : null
  if (expectedPhone !== null && normalizeTanzanianMobile(sms.directPhone) !== expectedPhone) {
    return { ok: false, error: { code: "phone_changed" } }
  }

  const parts = smsParts(sms.text)
  if (parts === null || parts > MAX_PARTS) return { ok: false, error: { code: "too_long" } }

  const { data, error } = await staff.rpc("reserve_result_sms", {
    interview_id: interviewId,
    parts,
    expected_result: sms.result,
    expected_score: sms.score,
    seen_releases: seenReleases,
    // Checked again under the lock, so a change in between is caught too.
    expected_phone: expectedPhone,
  })
  if (error) {
    if (error.message === "no_access") return { ok: false, error: { code: "no_access" } }
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: { code: "forbidden" } }
    if (error.message === "not-found" || error.code === "22P02") return { ok: false, error: { code: "not-found" } }
    if (REFUSALS.has(error.message)) return { ok: false, error: { code: error.message as ResultSmsRefusal } }
    console.error("Could not reserve a result SMS", error)
    return { ok: false, error: { code: "unavailable" } }
  }

  const reservation = data as Reservation
  if (reservation.outcome === "budget_reached") {
    return { ok: false, error: { code: "budget_reached", dailyBudget: reservation.daily_budget } }
  }

  const delivered = await deliverReserved(secret, send, {
    sendId: reservation.send_id,
    to: reservation.phone,
    message: sms.text,
  })
  if (!delivered.ok) return { ok: false, error: { code: "not_sent" } }
  return { ok: true, data: { phone: reservation.phone } }
}
