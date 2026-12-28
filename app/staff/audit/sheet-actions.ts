"use server"

import { managesStaff } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { DescribedAuditEntry } from "../_audit-words"
import { requireStaff } from "../session"
import { entryLink } from "./entry-link"
import { describedEntries } from "./rows"

export type EntryOutcome = { ok: true; entry: DescribedAuditEntry } | { ok: false; message: string }

/** One entry's changes and stored details, read when its row opens. On the caller's session, so audit_entries decides. */
export async function loadAuditEntry(id: number): Promise<EntryOutcome> {
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, message: "This entry could not be found." }
  const staff = await requireStaff()
  if (!managesStaff(staff)) return { ok: false, message: "You don't have access to the audit log." }
  const read = await describedEntries(await createClient(), { entry: id, limit: 1 })
  if (!read.ok) return { ok: false, message: read.error === "forbidden" ? "You don't have access to the audit log." : "This entry could not be loaded. Try again in a moment." }
  const entry = read.data.entries[0]
  return entry ? { ok: true, entry: { ...entry, link: entryLink(entry.link, staff) } } : { ok: false, message: "This entry could not be found." }
}
