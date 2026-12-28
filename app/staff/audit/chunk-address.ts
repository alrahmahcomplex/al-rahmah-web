import { DAY } from "@/lib/list-board"
import type { AuditAsk, AuditCursor } from "@/lib/services/system-audit"

import { recordAsked, type AuditWindow } from "./board"

// The address the page reads its next entries from (chunk/route.ts), written
// and read in one place.

const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/

export function chunkHref(window: AuditWindow, before: AuditCursor | null): string {
  const params = new URLSearchParams()
  if ("record" in window) params.set("record", window.record)
  else {
    if (window.from) params.set("from", window.from)
    if (window.to) params.set("to", window.to)
  }
  if (before) {
    params.set("at", before.at)
    params.set("id", String(before.id))
  }
  return `/staff/audit/chunk?${params}`
}

/** What the address asks for, or null when any part of it can't be read. */
export function readChunkAsk(params: URLSearchParams): AuditAsk | null {
  const [record, from, to, at, id] = ["record", "from", "to", "at", "id"].map((name) => params.get(name))
  if (record !== null && recordAsked(record) === null) return null
  if ((from !== null && !DAY.test(from)) || (to !== null && !DAY.test(to))) return null
  if ((at === null) !== (id === null)) return null
  if (at !== null && id !== null && !(MOMENT.test(at) && /^\d{1,15}$/.test(id))) return null
  return {
    ...(record !== null ? { record } : { from, to }),
    ...(at !== null && id !== null ? { before: { at, id: Number(id) } } : {}),
  }
}
