"use server"

import type { Permission } from "@/lib/permissions"
import { requestAccess, type AccessRequestPage } from "@/lib/services/access-requests"
import { createClient } from "@/utils/supabase/server"

import { namesOf } from "./request-state"

export type AskOutcome = { ok: true; to: string } | { ok: false; message: string }

// Request access from a page's No access state. The database checks who may
// ask, the page and the permissions, and keeps only what the role lacks.
export async function askForAccess(page: AccessRequestPage, needs: Permission[]): Promise<AskOutcome> {
  const supabase = await createClient()
  const sent = await requestAccess(supabase, page, needs)
  if (!sent.ok) return { ok: false, message: sent.error.message }
  return { ok: true, to: namesOf(sent.data.sentTo) }
}
