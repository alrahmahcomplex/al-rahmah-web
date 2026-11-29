"use server"

import { tanzaniaToday } from "@/lib/school-calendar"
import { searchCheckIn } from "@/lib/services/check-in-search"
import { SEARCH_QUERY_MAX } from "@/lib/services/staff-search"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { checkInHref, mayCheckIn } from "../check-in/permissions"
import { checkInView, type CheckInView } from "./check-in-search"

export type CheckInSearchAnswer = { ok: true; view: CheckInView } | { ok: false; error: "refused" | "unavailable" }

/**
 * Home's check-in bar as you type, after a short pause: the waiting
 * Admission form children the words find, for anyone who may view leads, as
 * the Admission Number lookup asks. A row opens check-in for staff who may
 * check in, and the student's record for anyone else, as Find the family
 * does (lookUpAdmissionNumber).
 */
export async function searchCheckInAction(query: string): Promise<CheckInSearchAnswer> {
  const typed = typeof query === "string" ? query.trim().slice(0, SEARCH_QUERY_MAX) : ""
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.view")
  if (!allowed.ok) return { ok: false, error: "refused" }
  if (typed === "") return { ok: true, view: { kind: "none" } }

  const found = await searchCheckIn(supabase, typed)
  if (!found.ok) return { ok: false, error: found.error === "forbidden" ? "refused" : "unavailable" }
  const checkIn = mayCheckIn(allowed.data.permissions)
  return { ok: true, view: checkInView(typed, found.data, tanzaniaToday(), (leadId) => (checkIn ? checkInHref(leadId) : null)) }
}
