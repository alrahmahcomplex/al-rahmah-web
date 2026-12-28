import type { NextRequest } from "next/server"

import { managesStaff } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { requireStaff } from "../../session"
import { readChunkAsk } from "../chunk-address"
import { auditChunk } from "../rows"

// The Audit page's next entries: the page paints with the newest ones, and
// the browser reads the rest of the days on show here, up to 1000 at a time.
// Read on the caller's session, so audit_entries decides what they see.
// Never cached.
export const dynamic = "force-dynamic"
export const maxDuration = 60

const STATUS = { forbidden: 403, invalid: 400, unavailable: 503 } as const
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } })

export async function GET(request: NextRequest) {
  const staff = await requireStaff()
  if (!managesStaff(staff)) return answer({ error: "forbidden" }, STATUS.forbidden)
  const ask = readChunkAsk(request.nextUrl.searchParams)
  if (!ask) return answer({ error: "invalid" }, STATUS.invalid)
  const chunk = await auditChunk(await createClient(), ask)
  return chunk.ok ? answer(chunk.data) : answer({ error: chunk.error }, STATUS[chunk.error])
}
