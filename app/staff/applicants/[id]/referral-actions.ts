"use server"

import { revalidatePath } from "next/cache"

import { asNotFound } from "@/lib/services/no-access"
import { findDiscountCode, setLeadReferralCode } from "@/lib/services/referral"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { referralOutcome, type ReferralLookup, type ReferralOutcome } from "./referral-outcome"

// The Referral code panel's Save and Clear, and the lookup that names the
// agent or Promo code as a code is typed. Server Actions take input from anyone who can
// post to them, so the shape is checked here; the database then checks the
// permission, the code and whether the lead is open.

export async function saveLeadReferralCode(leadId: string, code: string | null): Promise<ReferralOutcome> {
  const action = code === null ? "clear" : "set"
  if (typeof leadId !== "string") return referralOutcome({ ok: false, error: "not-found" }, action)
  if (code !== null && typeof code !== "string") return referralOutcome({ ok: false, error: "unknown-code" }, action)

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.edit")
  if (!allowed.ok) {
    const error = allowed.error === "signed-out" || allowed.error === "unavailable" ? allowed.error : "forbidden"
    return referralOutcome({ ok: false, error }, action)
  }

  const result = await setLeadReferralCode(supabase, leadId, code)
  if (result.ok) revalidatePath(`/staff/applicants/${leadId}`)
  return referralOutcome(result.ok ? result : { ok: false, error: asNotFound(result.error, "not-found") }, action)
}

// The agent record or Promo code a typed code belongs to, for staff who may
// edit the code. With `leadId`, what it would take off that existing
// application.
export async function lookUpReferralCode(code: string, leadId?: string): Promise<ReferralLookup> {
  if (typeof code !== "string" || code.trim() === "") return { status: "empty" }
  if (leadId !== undefined && typeof leadId !== "string") return { status: "unavailable" }
  // No code is longer than 20 characters, spaces aside.
  if (code.length > 60) return { status: "none" }

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.edit")
  if (!allowed.ok) return { status: "unavailable" }

  const found = await findDiscountCode(supabase, code, { leadId })
  if (!found.ok) return { status: "unavailable" }
  return found.data ? { status: "found", code: found.data } : { status: "none" }
}
