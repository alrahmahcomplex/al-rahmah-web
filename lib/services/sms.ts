import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { gsm7Length } from "@/lib/gsm7"
import { normalizeTanzanianMobile, withoutPlus } from "@/lib/phone"
import type { Result } from "@/lib/services/result"
import { BASE_DOMAIN, baseDomainFrom, DEMO_BASE_DOMAIN } from "@/lib/site-hosts"

// Every SMS the app sends (#503): confirmation numbers for self-confirm and
// resets, the courtesy SMS to the mobile on record, the approval SMS to a
// new agent who signed up by mobile, the Admission Numbers to the phone on a
// sent Admission form, and interview results. The database takes a
// place in the day's budget and checks the mobile's limits first
// (reserve_sms), the sender delivers it, then the result is recorded
// (record_sms), so the log holds every send whatever happened to it.

// A result SMS (kind "result") is reserved by reserve_result_sms, as the
// staff member who sends it (lib/services/result-sms.ts), not here.
export type SmsKind = "self_confirm" | "reset" | "courtesy" | "approved" | "admission_form"

// Delivers one message to a mobile written as 255 and nine digits, answering
// with the provider's request id or a short error code for the log.
export type SmsSender = (to: string, message: string) => Promise<Result<{ requestId: string }, string>>

// ---------------------------------------------------------------------------
// The senders. Beem Africa's send API (docs.beem.africa) with the school's
// sender name, keys from unprefixed variables so Next.js never ships them to
// a browser. Local runs and CI ask for a fake that sends nothing and logs the
// message (smsSender below), so no test spends the school's bundle.
// ---------------------------------------------------------------------------

const BEEM_SEND_URL = "https://apisms.beem.africa/v1/send"
const TIMEOUT_MS = 10_000

type BeemAnswer = { successful?: boolean; code?: number; request_id?: number | string; valid?: number }

export function beemSender(
  { apiKey, secretKey, senderId, timeoutMs = TIMEOUT_MS }: { apiKey: string; secretKey: string; senderId: string; timeoutMs?: number },
  fetchImpl: typeof fetch = fetch,
): SmsSender {
  const authorization = `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString("base64")}`
  return async (to, message) => {
    let response: Response
    try {
      response = await fetchImpl(BEEM_SEND_URL, {
        method: "POST",
        headers: { Authorization: authorization, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ source_addr: senderId, encoding: 0, message, recipients: [{ recipient_id: 1, dest_addr: to }] }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      return { ok: false, error: (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network" }
    }

    // The timeout covers reading the answer too: Beem may have taken the
    // message, so the log must say timeout, not the status line's 200.
    let answer: BeemAnswer | null = null
    try {
      answer = (await response.json()) as BeemAnswer
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === "TimeoutError") return { ok: false, error: "timeout" }
      if (response.ok) return { ok: false, error: "unreadable_answer" }
      answer = null
    }
    // Beem answers 100, "Message Submitted Successfully", with the request's
    // id. Anything short of all three is not proof the message was taken.
    const requestId = answer?.request_id
    if (
      response.ok &&
      answer?.successful === true &&
      answer?.code === 100 &&
      // valid: how many recipients Beem took; none means nothing will go.
      (answer?.valid === undefined || (typeof answer.valid === "number" && answer.valid > 0)) &&
      ((typeof requestId === "number" && Number.isFinite(requestId)) || (typeof requestId === "string" && requestId.trim() !== ""))
    ) {
      return { ok: true, data: { requestId: String(requestId) } }
    }
    if (response.ok && answer?.code === 100) return { ok: false, error: "unreadable_answer" }
    if (answer?.code !== undefined) return { ok: false, error: `beem_${answer.code}` }
    return { ok: false, error: `http_${response.status}` }
  }
}

// Sends nothing; logs where the message would have gone, for local runs.
export function fakeSender(log: (line: string) => void = console.info): SmsSender {
  let n = 0
  return async (to, message) => {
    n += 1
    log(`[fake SMS ${n}] to ${to}: ${message}`)
    return { ok: true, data: { requestId: `fake-${n}` } }
  }
}

// Whether this server talks to a Supabase on this machine: local runs and
// CI's test jobs do; every deployment talks to the hosted project.
function localSupabase(url: string | undefined): boolean {
  try {
    return url !== undefined && ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

// The demo sites' invented numbers (scripts/demo-site/demo-data.sql): every
// family the demo script makes has a mobile in +255 700 0xx xxx, a range no
// Tanzanian network gives out. Written as the sender gets it, without the +.
export const DEMO_INVENTED_MOBILE = /^2557000\d{5}$/

// On the demo sites only (owner, 2026-12-03): an SMS to an invented number
// never reaches Beem, so a demo spends none of the school's bundle. It still
// takes its place in the demo database's own daily budget and is recorded as
// sent, so every screen shows it exactly as production would. Anything else,
// a number someone typed in on the demo included, goes to Beem as usual.
function skippingInvented(send: SmsSender): SmsSender {
  return async (to, message) => {
    if (!DEMO_INVENTED_MOBILE.test(to)) return send(to, message)
    console.info(`[demo SMS] not sent to the invented number ${to}`)
    return { ok: true, data: { requestId: "demo-not-sent" } }
  }
}

// Beem with all three keys. The fake only where it is asked for by name
// (SMS_FAKE=1: .env.example for local runs, CI's test jobs) and the database
// is a local one, so no deployment can ever fake, whatever its environment
// variables say. Anything else, a deployment that lost a key included,
// refuses every send, so a missing key shows up as failed sends in the log
// rather than as numbers that silently never left.
// timeoutMs: the Send SMS hook passes a shorter one, so it answers Supabase
// within Supabase's own hook timeout (5 s).
// The demo sites' deployment (its base domain is DEMO_BASE_DOMAIN) wraps the
// sender so invented numbers are skipped; production's never is.
export function smsSender(env: Record<string, string | undefined> = process.env, { timeoutMs }: { timeoutMs?: number } = {}): SmsSender {
  const send = chooseSender(env, timeoutMs)
  // The deployment's own base domain, read at build, unless a caller (a test)
  // hands in an environment of its own.
  const baseDomain = env === process.env ? BASE_DOMAIN : baseDomainFrom(env.NEXT_PUBLIC_SITE_BASE_DOMAIN)
  return baseDomain === DEMO_BASE_DOMAIN ? skippingInvented(send) : send
}

function chooseSender(env: Record<string, string | undefined>, timeoutMs: number | undefined): SmsSender {
  const apiKey = env.BEEM_API_KEY
  const secretKey = env.BEEM_SECRET_KEY
  const senderId = env.BEEM_SENDER_ID
  if (apiKey && secretKey && senderId) return beemSender({ apiKey, secretKey, senderId, timeoutMs })
  if (env.SMS_FAKE === "1" && env.VERCEL_ENV !== "production" && localSupabase(env.NEXT_PUBLIC_SUPABASE_URL)) return fakeSender()
  console.error("BEEM_API_KEY, BEEM_SECRET_KEY and BEEM_SENDER_ID must be set to send SMS (or SMS_FAKE=1 outside Production).")
  return async () => ({ ok: false, error: "beem_keys_missing" })
}

// ---------------------------------------------------------------------------
// Each SMS part, one place in the budget. A message must be GSM-7, with the
// extension characters counting two: 160 characters for one SMS, 153 a part
// once joined. Anything needing another encoding (UCS-2, 70 a part) is
// refused before anything is reserved.
// ---------------------------------------------------------------------------

export { gsm7Length }

const ONE_SEGMENT = 160

export function fitsOneSms(message: string): boolean {
  return smsParts(message) === 1
}

// A joined SMS carries 153 characters a part. The form SMS (several students)
// may take up to MAX_PARTS; nothing else takes more than one.
const PER_PART = 153
export const MAX_PARTS = 4

// How many SMS parts a GSM-7 message costs as Beem bills it, or null when it
// is empty or needs another encoding.
export function smsParts(message: string): number | null {
  const length = gsm7Length(message)
  if (length === null || length === 0 || message.trim() === "") return null
  return length <= ONE_SEGMENT ? 1 : Math.ceil(length / PER_PART)
}

// ---------------------------------------------------------------------------
// Sending, with the budget and the log.
// ---------------------------------------------------------------------------

export type SmsError =
  | { kind: "invalid" }
  | { kind: "budget-reached" }
  | { kind: "mobile-limited" }
  // A form SMS for a form that already has one.
  | { kind: "duplicate" }
  | { kind: "provider-error"; code: string }
  | { kind: "unavailable" }

type Reservation = { outcome?: string; send_id?: string }

// Shared with a caller that stops waiting (the Send SMS hook): `reserved`
// turns true once the send has its place and goes to the provider;
// `abandoned`, set by the caller, stops a send that has neither yet.
export type SendGate = { reserved: boolean; abandoned: boolean }

// Sends one SMS through `send` after reserving its place. `supabase` holds the
// secret key: reserve_sms and record_sms accept nothing else. A form SMS
// names its form (`submissionKey`) and may take up to MAX_PARTS; every other
// kind must fit one SMS.
export async function sendSms(
  supabase: SupabaseClient,
  send: SmsSender,
  sms: { kind: SmsKind; to: string; agentId?: string | null; message: string; submissionKey?: string },
  gate?: SendGate,
): Promise<Result<{ sendId: string }, SmsError>> {
  const mobile = normalizeTanzanianMobile(sms.to)
  const parts = smsParts(sms.message)
  const form = sms.kind === "admission_form"
  if (!mobile || parts === null || parts > (form ? MAX_PARTS : 1) || form !== (sms.submissionKey !== undefined)) {
    return { ok: false, error: { kind: "invalid" } }
  }
  if (gate?.abandoned) return { ok: false, error: { kind: "unavailable" } }

  const reserved = await supabase.rpc("reserve_sms", {
    kind: sms.kind,
    to_phone: mobile,
    agent_id: sms.agentId ?? null,
    parts,
    submission_key: sms.submissionKey ?? null,
  })
  if (reserved.error) {
    console.error("Could not reserve an SMS", reserved.error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  const row = reserved.data as Reservation | null
  if (row?.outcome === "budget_reached") return { ok: false, error: { kind: "budget-reached" } }
  if (row?.outcome === "mobile_limited") return { ok: false, error: { kind: "mobile-limited" } }
  if (row?.outcome === "duplicate") return { ok: false, error: { kind: "duplicate" } }
  if (row?.outcome !== "reserved" || !row.send_id) {
    console.error("Unexpected SMS reservation", row)
    return { ok: false, error: { kind: "unavailable" } }
  }
  const sendId = row.send_id
  // Abandoned while reserving: never sent, and recorded as not sent. The
  // place stays counted, as a provider error's does.
  if (gate?.abandoned) {
    const recorded = await supabase.rpc("record_sms", { send_id: sendId, result: "provider_error", provider_request_id: null, error_code: "abandoned" })
    if (recorded.error) console.error("Could not record an SMS", sendId, recorded.error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  if (gate) gate.reserved = true
  return deliverReserved(supabase, send, { sendId, to: mobile, message: sms.message })
}

// Sends an SMS whose place is already reserved, then records how it went.
// `supabase` holds the secret key; `to` is a mobile as the database stores it.
export async function deliverReserved(
  supabase: SupabaseClient,
  send: SmsSender,
  { sendId, to, message }: { sendId: string; to: string; message: string },
): Promise<Result<{ sendId: string }, SmsError>> {
  let delivered: Result<{ requestId: string }, string>
  try {
    delivered = await send(withoutPlus(to), message)
  } catch (error) {
    console.error("The SMS sender threw", error)
    delivered = { ok: false, error: "sender_threw" }
  }

  // The SMS has gone (or not) either way, so a failure to record is logged,
  // not reported as the send's result.
  const recorded = await supabase.rpc("record_sms", {
    send_id: sendId,
    result: delivered.ok ? "sent" : "provider_error",
    provider_request_id: delivered.ok ? delivered.data.requestId : null,
    error_code: delivered.ok ? null : delivered.error,
  })
  if (recorded.error) console.error("Could not record an SMS", sendId, recorded.error)

  if (!delivered.ok) {
    console.error("An SMS could not be sent", sendId, delivered.error)
    return { ok: false, error: { kind: "provider-error", code: delivered.error } }
  }
  return { ok: true, data: { sendId } }
}
