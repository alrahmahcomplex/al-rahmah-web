import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE, listViewCookie } from "@/components/kit/shell/cookies"
import { tanzaniaToday } from "@/lib/school-calendar"
import { managesStaff } from "@/lib/services/staff-auth"
import { getAuditActors } from "@/lib/services/system-audit"
import { createClient } from "@/utils/supabase/server"

import StaffForbidden from "../forbidden"
import { requireStaff } from "../session"
import { AuditBoard } from "./audit-board"
import { AUDIT_ROWS, auditWindow, currentAddress, parseAuditBoard, windowKey } from "./board"
import { auditChunk } from "./rows"

export const metadata: Metadata = {
  title: pageTitle("Audit"),
}

// The first paint's entries; the browser reads the rest (chunk/route.ts).
const FIRST = 500

// Every recorded change and action, newest first: all of them for the Super
// Admin (#237, #504); for someone whose role manages another role, their own
// and those of the staff they manage or managed, which audit_entries decides.
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff()
  if (!managesStaff(staff)) return <StaffForbidden title="Audit" thing="the audit log" />

  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(await searchParams)) for (const each of [value ?? []].flat()) params.append(name, each)
  const supabase = await createClient()
  // A link saved before the standard table opens the list it asked for.
  if (currentAddress(params, () => undefined)) {
    const actors = params.has("actor") ? await getAuditActors(supabase) : null
    redirect(currentAddress(params, (id) => (actors?.ok ? actors.data.find((each) => each.id === id)?.name : undefined))!)
  }
  const today = tanzaniaToday()
  const window = auditWindow(parseAuditBoard(params), today)
  const [chunk, jar] = await Promise.all([auditChunk(supabase, { ...window, limit: FIRST }), cookies()])
  if (!chunk.ok) {
    if (chunk.error === "forbidden") return <StaffForbidden title="Audit" thing="the audit log" />
    return (
      <>
        <PageHeader title="Audit" />
        <Note tone="bad" role="alert">
          The audit could not be loaded. Try again in a moment.
        </Note>
      </>
    )
  }

  return (
    <AuditBoard
      first={{ window: windowKey(window), chunk: chunk.data }}
      today={today}
      seesPayments={staff.permissions.includes("payments.view")}
      savedRows={parseRows(jar.get(LIST_ROWS_COOKIE)?.value) ?? AUDIT_ROWS}
      savedView={jar.get(listViewCookie("audit"))?.value}
    />
  )
}
