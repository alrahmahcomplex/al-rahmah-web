import type { SupabaseClient } from "@supabase/supabase-js"

import { STANDARD_INTERVIEW_FEE } from "@/lib/referral-link"

import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// The interview module (slice 5, #26): registering a lead for interview,
// recording and correcting its result, marking its fee Paid or Not Paid, and
// reading its interviews. Every write is a database function that checks the
// permission itself and refuses a closed lead, so these calls only translate
// what the database answers.

// Conditional: below the pass mark, taken on an agreement the family signs
// with the head of school before paying the School fee.
export type InterviewResult = "Passed" | "Conditional" | "Failed"
export type InterviewFeeStatus = "Paid" | "Not Paid"
export type NextAction = "Complete enrollment" | "Sign the agreement, then complete enrollment" | "Contact the admissions office"

// ---------------------------------------------------------------------------
// Registering a lead for interview.
// ---------------------------------------------------------------------------

export type Registration = {
  interviewId: string
  // The S/N and the enrollment year it was issued in. Neither changes later.
  serialNumber: number
  enrollmentYear: number
  // True for a retaken interview after a Retake reopening.
  retake: boolean
}

export type RegisterError =
  // The lead already has an interview, or is past Visited.
  | "already_registered"
  // Declined, Inactive or Archived: read-only.
  | "lead_closed"
  | "lead_enrolled"
  | "forbidden"
  | "not_found"
  | "unavailable"

type RegistrationRow = { interview_id: string; serial_number: number; serial_year: number; retake: boolean }

// Registers an Applied or Visited lead for its first interview, or a lead
// reopened with Retake the interview for its one retaken interview, and gives
// it the next S/N for its enrollment year. Needs interviews.record.
export async function registerForInterview(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<Registration, RegisterError> | NoAccess> {
  const { data, error } = await supabase.rpc("register_for_interview", { lead_id: leadId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    // 42501: the function isn't granted to the caller at all, as for someone
    // signed out.
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    // A malformed id is a missing lead, not an outage.
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "lead_closed" || error.message === "lead_enrolled" || error.message === "already_registered") {
      return { ok: false, error: error.message }
    }
    console.error("Could not register a lead for interview", error)
    return { ok: false, error: "unavailable" }
  }

  const row = data as RegistrationRow
  return {
    ok: true,
    data: {
      interviewId: row.interview_id,
      serialNumber: row.serial_number,
      enrollmentYear: row.serial_year,
      retake: row.retake === true,
    },
  }
}

// Which registration the lead takes now: its first interview, its one
// retaken interview after a Retake reopening, or none (null). Needs
// leads.view; registering still needs interviews.record.
export type RegistrationKind = "first" | "retake"

export async function getInterviewRegistration(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<RegistrationKind | null, "forbidden" | "not_found" | "unavailable"> | NoAccess> {
  const { data, error } = await supabase.rpc("interview_registration_open", { lead_id: leadId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    console.error("Could not read whether a lead can be registered for interview", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: data === "first" || data === "retake" ? data : null }
}

// ---------------------------------------------------------------------------
// Recording and correcting an interview result.
// ---------------------------------------------------------------------------

export type InterviewResultInput = {
  // YYYY-MM-DD, today in Tanzania or earlier, and not before registration.
  interviewDate: string
  result: InterviewResult
  // A percentage from 0 to 100, to one decimal place at most.
  score: number
}

export type RecordedResult = {
  // True when this set the interview's first result, false for a correction.
  firstRecording: boolean
  // False when a correction matched what was already recorded, so nothing
  // was written.
  changed: boolean
}

export type RecordResultError =
  // The date, result or score is missing.
  | "incomplete"
  | "score_out_of_range"
  | "score_too_precise"
  // Later than today in Tanzania time.
  | "date_in_future"
  | "date_before_registration"
  | "lead_closed"
  | "forbidden"
  | "not_found"
  | "unavailable"

const RECORD_REFUSALS: ReadonlySet<string> = new Set<RecordResultError>([
  "incomplete",
  "score_out_of_range",
  "score_too_precise",
  "date_in_future",
  "date_before_registration",
  "lead_closed",
])

type RecordedRow = { first_recording: boolean; changed: boolean }

// Records the interview's date, result and score, or corrects them. The first
// recording on the lead's current interview moves the lead to Interviewed,
// recording its visit on the interview date first if it was still Applied.
// A correction changes only the interview. Needs interviews.record, and
// visits.record for an Applied lead.
export async function recordInterviewResult(
  supabase: SupabaseClient,
  interviewId: string,
  { interviewDate, result, score }: InterviewResultInput,
): Promise<Result<RecordedResult, RecordResultError> | NoAccess> {
  const { data, error } = await supabase.rpc("record_interview_result", {
    interview_id: interviewId,
    interviewed_on: interviewDate,
    outcome: result,
    score,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (RECORD_REFUSALS.has(error.message)) return { ok: false, error: error.message as RecordResultError }
    // 22007/22008: a date the database can't read.
    if (error.code === "22007" || error.code === "22008") return { ok: false, error: "incomplete" }
    console.error("Could not record an interview result", error)
    return { ok: false, error: "unavailable" }
  }

  const row = data as RecordedRow
  return { ok: true, data: { firstRecording: row.first_recording, changed: row.changed } }
}

// ---------------------------------------------------------------------------
// The agreement of a Conditional result.
// ---------------------------------------------------------------------------

export type MarkAgreementError =
  // The interview's result isn't Conditional.
  | "not_conditional"
  // An earlier interview of a lead with a retaken one.
  | "not_current"
  | "lead_closed"
  | "forbidden"
  | "not_found"
  | "unavailable"

const MARK_REFUSALS: ReadonlySet<string> = new Set<MarkAgreementError>(["not_conditional", "not_current", "lead_closed"])

// Marks the agreement of the lead's current, Conditional interview signed.
// Marking one already marked changes nothing (alreadySigned). Needs
// agreements.mark, which the heads of school hold.
export async function markAgreementSigned(
  supabase: SupabaseClient,
  interviewId: string,
): Promise<Result<{ alreadySigned: boolean }, MarkAgreementError> | NoAccess> {
  const { data, error } = await supabase.rpc("mark_agreement_signed", { interview_id: interviewId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (MARK_REFUSALS.has(error.message)) return { ok: false, error: error.message as MarkAgreementError }
    console.error("Could not mark an agreement signed", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: { alreadySigned: (data as { already_signed: boolean }).already_signed === true } }
}

export type InterviewAgreement = {
  signedAt: string
  // The name of who marked it, or null for a staff record that can't be read.
  signedBy: string | null
}

// When an interview's agreement was marked signed and by whom, or null while
// it is not. Needs leads.view.
export async function getInterviewAgreement(
  supabase: SupabaseClient,
  interviewId: string,
): Promise<Result<InterviewAgreement | null, "forbidden" | "unavailable"> | NoAccess> {
  const { data, error } = await supabase.rpc("interview_agreement", { interview_id: interviewId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not read an interview's agreement", error)
    return { ok: false, error: "unavailable" }
  }
  const [row] = (data ?? []) as { signed_at: string; signed_by: string | null }[]
  return { ok: true, data: row ? { signedAt: row.signed_at, signedBy: row.signed_by } : null }
}

// ---------------------------------------------------------------------------
// Marking the interview fee Paid or Not Paid.
// ---------------------------------------------------------------------------

export type FeeStatusInput = "paid" | "not_paid"

export type FeeStatusChange = {
  feeStatus: InterviewFeeStatus
  // Whole TZS, locked by marking it Paid; null once it is Not Paid again.
  lockedAmount: number | null
  // Whether the locked amount includes an Approved Referral code's discount.
  discountApplied: boolean
}

export type FeeStatusError =
  // The fee already has that status.
  | "no_change"
  | "lead_closed"
  | "forbidden"
  | "not_found"
  | "unavailable"

const FEE_STATUSES: Readonly<Record<FeeStatusInput, InterviewFeeStatus>> = { paid: "Paid", not_paid: "Not Paid" }

type FeeStatusRow = { fee_status: InterviewFeeStatus; locked_amount: number | null; discount_applied: boolean }

// Marks the interview fee Paid, locking the amount the fee comes to now, or
// Not Paid, releasing the lock. Nobody gives an amount: the database works it
// out. Needs interview_payments.record, which only the Accountant holds.
export async function setInterviewFeeStatus(
  supabase: SupabaseClient,
  interviewId: string,
  status: FeeStatusInput,
): Promise<Result<FeeStatusChange, FeeStatusError> | NoAccess> {
  const { data, error } = await supabase.rpc("set_interview_fee_status", {
    interview_id: interviewId,
    // Anything but the two statuses reaches the database as null, which it
    // refuses without changing anything.
    fee_status: Object.hasOwn(FEE_STATUSES, status) ? FEE_STATUSES[status] : null,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    // `forbidden`: the amount is read with leads.view, which a role allowed
    // to mark the fee might lack.
    if (error.message === "not_permitted" || error.message === "forbidden" || error.code === "42501") {
      return { ok: false, error: "forbidden" }
    }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "no_change" || error.message === "lead_closed") return { ok: false, error: error.message }
    console.error("Could not set an interview fee status", error)
    return { ok: false, error: "unavailable" }
  }

  const row = data as FeeStatusRow
  return { ok: true, data: { feeStatus: row.fee_status, lockedAmount: row.locked_amount, discountApplied: row.discount_applied } }
}

// ---------------------------------------------------------------------------
// Reading a lead's interviews.
// ---------------------------------------------------------------------------

export type LeadInterview = {
  id: string
  serialNumber: number
  // The enrollment year the S/N was issued in, which may differ from the
  // lead's after a correction.
  enrollmentYear: number
  registeredAt: string
  // The date, result and score are all set or all empty.
  interviewDate: string | null
  result: InterviewResult | null
  score: number | null
  nextAction: NextAction | null
  feeStatus: InterviewFeeStatus
  // Whole TZS: the amount locked when the fee was marked Paid, else what the
  // fee comes to now.
  amount: number
  // Whether the amount includes an Approved Referral code's discount. For a
  // locked amount, whether it was the discounted fee.
  discountApplied: boolean
  // When the agreement of a Conditional result was marked signed; null while
  // it is not. Kept if the result is corrected away from Conditional, so read
  // it only with a Conditional result.
  agreementSignedAt: string | null
}

export type LeadInterviewsError = "forbidden" | "not_found" | "unavailable"

type InterviewRow = {
  id: string
  serial_number: number
  serial_year: number
  registered_at: string
  interview_date: string | null
  result: InterviewResult | null
  score: number | string | null
  fee_status: InterviewFeeStatus
  locked_amount: number | null
  locked_discount_applied: boolean | null
  agreement_signed_at: string | null
}

export function nextActionOf(result: InterviewResult | null): NextAction | null {
  if (result === "Passed") return "Complete enrollment"
  if (result === "Conditional") return "Sign the agreement, then complete enrollment"
  if (result === "Failed") return "Contact the admissions office"
  return null
}

// The lead's interviews, current (newest registration) first. Row-level
// security shows interviews only to staff who may view leads, so for anyone
// else the list is empty.
export async function getLeadInterviews(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<LeadInterview[], LeadInterviewsError> | NoAccess> {
  const { data, error } = await supabase
    .from("interviews")
    .select("id, serial_number, serial_year, registered_at, interview_date, result, score, fee_status, locked_amount, locked_discount_applied, agreement_signed_at")
    .eq("lead", leadId)
    .order("registered_at", { ascending: false })
    .order("serial_number", { ascending: false })
    .overrideTypes<InterviewRow[], { merge: false }>()

  if (error && error.code === "22P02") return { ok: false, error: "not_found" }
  if (error) {
    console.error("Could not read a lead's interviews", error)
    return { ok: false, error: "unavailable" }
  }

  // What an unpaid fee comes to now, asked once for the lead.
  let expected: { amount: number; discount_applied: boolean } | null = null
  const rows = data ?? []
  if (rows.some((row) => row.fee_status !== "Paid")) {
    const answer = await supabase.rpc("expected_interview_amount", { lead_id: leadId }).single<{ amount: number; discount_applied: boolean }>()
    const denied = noAccess(answer.error)
    if (denied) return denied
    if (answer.error) {
      if (answer.error.message === "forbidden") return { ok: false, error: "forbidden" }
      if (answer.error.message === "not_found") return { ok: false, error: "not_found" }
      console.error("Could not read a lead's interview fee", answer.error)
      return { ok: false, error: "unavailable" }
    }
    expected = answer.data
  }

  return {
    ok: true,
    data: rows.map((row) => {
      // The database keeps an amount, and whether it was discounted, locked
      // exactly while the fee is Paid, so every other row has the expected
      // amount read above, or the standard fee before any discount if that
      // read gave nothing.
      const fee =
        row.locked_amount !== null
          ? { amount: row.locked_amount, discountApplied: row.locked_discount_applied === true }
          : { amount: expected?.amount ?? STANDARD_INTERVIEW_FEE, discountApplied: expected?.discount_applied ?? false }
      return {
        id: row.id,
        serialNumber: row.serial_number,
        enrollmentYear: row.serial_year,
        registeredAt: row.registered_at,
        interviewDate: row.interview_date,
        result: row.result,
        score: row.score === null ? null : Number(row.score),
        nextAction: nextActionOf(row.result),
        feeStatus: row.fee_status,
        amount: fee.amount,
        discountApplied: fee.discountApplied,
        agreementSignedAt: row.agreement_signed_at,
      }
    }),
  }
}
