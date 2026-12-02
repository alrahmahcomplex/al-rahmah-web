import type { LeadHistoryEntry } from "@/lib/services/audit"

// The Admission form SMS's history entry (prototype KA76QVeYBjdbNQn6RD63t9),
// for describe.ts: once the SMS with a form's Admission Numbers has gone, each
// student the form named gets this action event, by the Admission form. Its
// details are the student's Admission Number and the mobile it went to.

const ACTION = "admission_sms_sent"

export const ADMISSION_SMS_LABELS: Readonly<Record<string, string>> = {
  admission_number: "Admission Number",
  sent_to: "Sent to",
}

export function isAdmissionSms(entry: Pick<LeadHistoryEntry, "record" | "action">): boolean {
  return entry.record === null && entry.action === ACTION
}

export function admissionSmsLabel(action: string, field: string): string | null {
  return action === ACTION ? (ADMISSION_SMS_LABELS[field] ?? null) : null
}

export const ADMISSION_SMS_SUMMARY = "sent the Admission Number by SMS"
