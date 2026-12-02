import { formatScore } from "@/lib/result-messages"
import type { LeadHistoryEntry } from "@/lib/services/audit"

// A result release's history entry (slice 6), for describe.ts. A release is an
// action event: it changed no row, and its details say what was sent.

const ACTION = "result_released"
// A result SMS Beem didn't take (lib/services/result-sms.ts): no release.
const FAILED = "result_sms_failed"

const CHANNELS: Readonly<Record<string, string>> = { whatsapp: "WhatsApp", sms: "SMS" }

// Labels for this event's own details only.
export const RESULT_RELEASE_LABELS: Readonly<Record<string, string>> = {
  serial_number: "S/N",
  number_used: "Sent to",
  template_id: "Message",
}

export const RESULT_SMS_FAILED_SUMMARY = "tried to send the result by SMS, but Beem didn't take it, so no release was recorded"

// Labels for a failed result SMS. The error code is for the SMS log, not the
// history.
export const RESULT_SMS_FAILED_LABELS: Readonly<Record<string, string>> = { serial_number: "S/N" }
export const RESULT_SMS_FAILED_HIDDEN: ReadonlySet<string> = new Set(["interview_id", "error_code"])

// The summary already says the channel, whether it went through Beem, the
// result and score; the interview id is for the database.
export const RESULT_RELEASE_HIDDEN: ReadonlySet<string> = new Set(["interview_id", "channel", "result", "score", "sent_through"])

const NUMBERS: Readonly<Record<string, string>> = {
  whatsapp: "The parent's WhatsApp number",
  direct: "The parent's direct phone",
}

const TEMPLATES: Readonly<Record<string, string>> = {
  whatsapp_passed_v1: "WhatsApp, Passed (version 1)",
  whatsapp_failed_v1: "WhatsApp, Failed (version 1)",
  sms_passed_v1: "SMS, Passed (version 1)",
  sms_failed_v1: "SMS, Failed (version 1)",
  whatsapp_conditional_v1: "WhatsApp, Conditional (version 1)",
  sms_conditional_v1: "SMS, Conditional (version 1)",
  whatsapp_failed_v2: "WhatsApp, Failed (version 2)",
  sms_failed_v2: "SMS, Failed (version 2)",
}

export function isResultSmsFailed(entry: Pick<LeadHistoryEntry, "record" | "action">): boolean {
  return entry.record === null && entry.action === FAILED
}

export function isResultRelease(entry: Pick<LeadHistoryEntry, "record" | "action">): boolean {
  return entry.record === null && entry.action === ACTION
}

export function resultReleaseLabel(action: string, field: string): string | null {
  if (action === FAILED) return RESULT_SMS_FAILED_LABELS[field] ?? null
  return action === ACTION ? (RESULT_RELEASE_LABELS[field] ?? null) : null
}

export function resultReleaseValue(action: string, field: string, value: unknown): string | null {
  if (action !== ACTION) return null
  if (field === "number_used") return NUMBERS[String(value)] ?? null
  if (field === "template_id") return TEMPLATES[String(value)] ?? null
  return null
}

// "sent the result by WhatsApp: Passed, 78%", or "sent the result by SMS
// through Beem: Passed, 78%" once the app sends it.
export function resultReleaseSummary(entry: LeadHistoryEntry): string {
  const detail = new Map(entry.changes.map((c) => [c.field, c.to]))
  const channel = CHANNELS[String(detail.get("channel"))] ?? String(detail.get("channel"))
  const score = detail.get("score")
  const scoreText = typeof score === "number" ? formatScore(score) : String(score)
  const through = detail.get("sent_through") === "beem" ? " through Beem" : ""
  return `sent the result by ${channel}${through}: ${String(detail.get("result"))}, ${scoreText}`
}
