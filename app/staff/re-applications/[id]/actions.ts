"use server"

import { revalidatePath } from "next/cache"

import { asNotFound } from "@/lib/services/no-access"
import { markReApplicationReviewed, notThisChild } from "@/lib/services/re-applications"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { notThisChildOutcome, type NotThisChildOutcome } from "./not-this-child-outcome"
import { markReviewedOutcome, type MarkReviewedOutcome } from "./outcome"

// Marks a re-application reviewed by the signed-in staff member. The database
// checks leads.edit itself and records the review once.
export async function markReviewedAction(reApplicationId: string): Promise<MarkReviewedOutcome> {
  if (typeof reApplicationId !== "string") return markReviewedOutcome({ ok: false, error: "not-found" })

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.edit")
  if (!allowed.ok) {
    const error = allowed.error === "signed-out" || allowed.error === "unavailable" ? allowed.error : "forbidden"
    return markReviewedOutcome({ ok: false, error })
  }

  const result = await markReApplicationReviewed(supabase, reApplicationId)
  // The re-application, its lead's list, the queue and the count in the
  // navigation all change.
  if (result.ok || result.error === "no-change") revalidatePath("/staff", "layout")
  return markReviewedOutcome(result.ok ? { ok: true } : { ok: false, error: asNotFound(result.error, "not-found") })
}

// Not this child (#590): makes a new application from a form matched to a
// current student by name. The database checks leads.edit, that the form was
// matched by name, and that it is used once.
export async function notThisChildAction(reApplicationId: string): Promise<NotThisChildOutcome> {
  if (typeof reApplicationId !== "string") return notThisChildOutcome({ ok: false, error: "not-found" })

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.edit")
  if (!allowed.ok) {
    const error = allowed.error === "signed-out" || allowed.error === "unavailable" ? allowed.error : "forbidden"
    return notThisChildOutcome({ ok: false, error })
  }

  const result = await notThisChild(supabase, reApplicationId)
  // The re-application, the queue, its count and the new application change.
  if (result.ok || result.error === "already-used") revalidatePath("/staff", "layout")
  return notThisChildOutcome(result.ok ? { ok: true } : { ok: false, error: asNotFound(result.error, "not-found") })
}
