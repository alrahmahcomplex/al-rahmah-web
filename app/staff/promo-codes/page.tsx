import type { Metadata } from "next"
import { cookies, headers } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE, listViewCookie } from "@/components/kit/shell/cookies"
import { requestOrigin } from "@/lib/agent-registration"
import { tanzaniaToday } from "@/lib/school-calendar"
import { getHighestAgentDiscount } from "@/lib/services/discount-codes"
import { listPromoCodes } from "@/lib/services/promo-codes"
import { createClient } from "@/utils/supabase/server"

import { mayDelete } from "../_delete-records/words"
import { seenRows } from "../_table/seen-rows"
import StaffForbidden from "../forbidden"
import { requireStaff } from "../session"
import { PROMO_TABLE, promoRows } from "./board"
import { PromoCodes } from "./promo-codes"

export const metadata: Metadata = {
  title: pageTitle("Promo codes"),
}

// Saving the table's cells runs on this page.
export const maxDuration = 60

// Promo codes: school codes for campaigns and groups, with a name and an
// amount off the interview fee, never an agent and never commission. Every
// staff member who reads applicants sees them; discount_codes.manage
// creates and changes them. The rows-per-page and Change view cookies are read
// here, so the first paint matches what this computer last picked.
export default async function PromoCodesPage() {
  const staff = await requireStaff()
  if (!staff.permissions.includes("leads.view")) return <StaffForbidden title="Promo codes" thing="promo codes" />
  const canManage = staff.permissions.includes("discount_codes.manage")

  const supabase = await createClient()
  const [codes, highest, requestHeaders, jar] = await Promise.all([
    listPromoCodes(supabase),
    canManage ? getHighestAgentDiscount(supabase) : null,
    headers(),
    cookies(),
  ])

  if (!codes.ok) {
    return (
      <>
        <PageHeader title="Promo codes" />
        <Note tone="bad" role="alert">
          Promo codes could not be loaded. Try again in a moment.
        </Note>
      </>
    )
  }

  return (
    <PromoCodes
      rows={seenRows(PROMO_TABLE, staff, promoRows(codes.data))}
      highestAgentAmount={highest?.ok ? highest.data : null}
      canManage={canManage}
      today={tanzaniaToday()}
      origin={requestOrigin(requestHeaders)}
      savedRows={parseRows(jar.get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      savedView={jar.get(listViewCookie(PROMO_TABLE.key))?.value}
      canDelete={mayDelete(staff.permissions, "promo_code")}
    />
  )
}
