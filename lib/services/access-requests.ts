import type { SupabaseClient } from "@supabase/supabase-js"

import type { Permission } from "@/lib/permissions"

import type { Result } from "./result"

// Access requests (school split, #619, ADR 0003 amendment of 2026-12-03): a
// staff member asks for access their role lacks, from a page that shows them
// No access. The request goes to the people in the role that manages theirs,
// or to the Super Admin; they add it on Staff and roles, or decline it.

// The pages a request is sent from: the database's fixed keys.
export type AccessRequestPage = "applicants" | "family" | "home" | "interviews" | "follow_ups" | "re_applications" | "enrollments"

// How the Access request card names each page: "From Applicants".
export const ACCESS_REQUEST_PAGE_NAMES: Record<AccessRequestPage, string> = {
  applicants: "Applicants",
  family: "the Family page",
  home: "Home",
  interviews: "Interviews",
  follow_ups: "Follow-ups",
  re_applications: "Re-applications",
  enrollments: "Enrollments",
}

export type AccessRequestState = "waiting" | "declined" | "added"

// A request waiting for the signed-in person to answer.
export type WaitingAccessRequest = {
  id: string
  staffId: string
  name: string
  roleId: string
  page: AccessRequestPage
  needs: Permission[]
  askedAt: string
}

// The signed-in person's newest request for the role they hold.
export type MyAccessRequest = {
  id: string
  state: AccessRequestState
  page: AccessRequestPage
  needs: Permission[]
  askedAt: string
  decidedAt: string | null
  // Who declined or added it.
  decidedBy: string | null
  // While it waits: the people it went to.
  sentTo: string[]
}

export type AccessRequestRefusalCode =
  | "forbidden"
  | "unknown_page"
  | "unknown_permission"
  | "nothing_needed"
  | "not_found"
  | "already_answered"
  | "unavailable"

export type AccessRequestRefusal = { code: AccessRequestRefusalCode; message: string }

// The one place an access request refusal becomes the sentence a person reads.
const MESSAGES: Record<AccessRequestRefusalCode, string> = {
  forbidden: "Your role can't make that change.",
  unknown_page: "That page no longer exists. Reload the page and try again.",
  unknown_permission: "That permission no longer exists. Reload the page and try again.",
  nothing_needed: "Your role already has that access. Reload the page.",
  not_found: "That request no longer exists. Reload the page.",
  already_answered: "That request was already answered. Reload the page.",
  unavailable: "The change could not be saved. Try again in a moment.",
}

function refusal(code: AccessRequestRefusalCode): AccessRequestRefusal {
  return { code, message: MESSAGES[code] }
}

function refusalFrom(error: { message: string }, what: string): AccessRequestRefusal {
  if (error.message in MESSAGES && error.message !== "unavailable") return refusal(error.message as AccessRequestRefusalCode)
  console.error(`Could not ${what}`, error)
  return refusal("unavailable")
}

// Ask for the permissions in needs, from page. Answers the people it went to.
export async function requestAccess(
  supabase: SupabaseClient,
  page: AccessRequestPage,
  needs: readonly Permission[],
): Promise<Result<{ id: string; sentTo: string[] }, AccessRequestRefusal>> {
  const { data, error } = await supabase.rpc("request_access", { page, needs })
  if (error) return { ok: false, error: refusalFrom(error, "send the access request") }
  const sent = data as { id: string; to: string[] }
  return { ok: true, data: { id: sent.id, sentTo: sent.to } }
}

// The people a request for needs would go to now.
export async function getAccessRequestReceivers(
  supabase: SupabaseClient,
  needs: readonly Permission[],
): Promise<Result<string[], "unavailable">> {
  const { data, error } = await supabase.rpc("access_request_receivers", { needs })
  if (error) {
    console.error("Could not read who an access request goes to", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: (data as string[] | null) ?? [] }
}

type MyRow = {
  id: string
  state: AccessRequestState
  page: AccessRequestPage
  needs: Permission[]
  asked_at: string
  decided_at: string | null
  decided_by_name: string | null
  sent_to: string[]
}

export async function getMyAccessRequest(supabase: SupabaseClient): Promise<Result<MyAccessRequest | null, "unavailable">> {
  const { data, error } = await supabase.rpc("my_access_request").maybeSingle<MyRow>()
  if (error) {
    console.error("Could not read the access request", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: true, data: null }
  return {
    ok: true,
    data: {
      id: data.id,
      state: data.state,
      page: data.page,
      needs: data.needs,
      askedAt: data.asked_at,
      decidedAt: data.decided_at,
      decidedBy: data.decided_by_name,
      sentTo: data.sent_to,
    },
  }
}

type WaitingRow = {
  id: string
  staff_id: string
  full_name: string
  role_id: string
  page: AccessRequestPage
  needs: Permission[]
  asked_at: string
}

export async function getWaitingAccessRequests(
  supabase: SupabaseClient,
): Promise<Result<WaitingAccessRequest[], "unavailable">> {
  const { data, error } = await supabase.rpc("waiting_access_requests")
  if (error) {
    console.error("Could not read the waiting access requests", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as WaitingRow[]).map((row) => ({
      id: row.id,
      staffId: row.staff_id,
      name: row.full_name,
      roleId: row.role_id,
      page: row.page,
      needs: row.needs,
      askedAt: row.asked_at,
    })),
  }
}

// Decline a request sent to the signed-in person. Answers the asker's name.
export async function declineAccessRequest(
  supabase: SupabaseClient,
  requestId: string,
): Promise<Result<{ name: string }, AccessRequestRefusal>> {
  const { data, error } = await supabase.rpc("decline_access_request", { request_id: requestId })
  if (error) return { ok: false, error: refusalFrom(error, "decline the access request") }
  return { ok: true, data: { name: (data as { name: string }).name } }
}
