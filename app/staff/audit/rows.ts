import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { tanzaniaToday } from "@/lib/school-calendar"
import type { Result } from "@/lib/services/result"
import { getAuditActors, readAuditEntries, type AuditAsk, type AuditCursor, type AuditError } from "@/lib/services/system-audit"
import { getAuditLookups } from "@/lib/services/system-audit-lookups"

import { describeAuditEntries, type DescribedAuditEntry } from "../_audit-words"
import type { AuditBoardRow } from "./board"

/** Some of the entries a window holds, newest first: how many match from here on, and where the next ones start. */
export type AuditChunk = { rows: AuditBoardRow[]; total: number; next: AuditCursor | null }

/** The entries asked for, in the words the page shows, with the names they need. */
export async function describedEntries(
  supabase: SupabaseClient,
  ask: AuditAsk,
): Promise<Result<{ entries: DescribedAuditEntry[]; total: number; next: AuditCursor | null }, AuditError>> {
  const [read, actors] = await Promise.all([readAuditEntries(supabase, ask), getAuditActors(supabase)])
  if (!read.ok) return read
  const { entries, total, next } = read.data
  // A staff list that can't be read leaves some records unnamed, never the page empty.
  const lookups = entries.length > 0 ? await getAuditLookups(supabase, entries, actors.ok ? actors.data : []) : undefined
  return { ok: true, data: { entries: describeAuditEntries(entries, lookups), total, next } }
}

const ADMISSION_NUMBER = /^ADMSN-\d{5}$/

/** An entry as the list needs it. */
export function boardRow(entry: DescribedAuditEntry): AuditBoardRow {
  const { title, subtitle } = entry.record
  return {
    id: entry.id,
    at: entry.at,
    day: tanzaniaToday(new Date(entry.at)),
    when: entry.when,
    actor: entry.actor,
    event: entry.event,
    area: entry.areaLabel,
    record: title,
    caption: subtitle,
    admissionNumber: subtitle !== null && ADMISSION_NUMBER.test(subtitle) ? subtitle : null,
  }
}

export async function auditChunk(supabase: SupabaseClient, ask: AuditAsk): Promise<Result<AuditChunk, AuditError>> {
  const read = await describedEntries(supabase, ask)
  if (!read.ok) return read
  const { entries, total, next } = read.data
  return { ok: true, data: { rows: entries.map(boardRow), total, next } }
}
