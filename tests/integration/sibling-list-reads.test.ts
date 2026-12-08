import { randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"

import { type SiblingFollowUp } from "@/lib/services/leads"

import { createThrowawayStaff, signedIn } from "../support/db"
import { SEEDED_AGENT } from "../support/fixtures"

// Which of `mine` the follow-up list holds.
async function inList(by: SupabaseClient, kind: SiblingFollowUp, mine: string[]) {
  const { data, error } = await by.rpc("leads_for_sibling_follow_up", { kind }).select("id").in("id", mine)
  if (error) return { error: error.message }
  return { ids: (data as { id: string }[]).map((r) => r.id).sort() }
}

describe("leads_for_sibling_follow_up", () => {
  test("refuses the fee lists without payments.view, an unknown kind, and the agent", async () => {
    const reader = await signedIn(await createThrowawayStaff(["leads.view"]))
    for (const kind of ["kept_ten", "no_full", "fee_edit_needed"] as const) {
      expect(await inList(reader, kind, [randomUUID()])).toEqual({ error: "not_permitted" })
    }
    expect(await inList(reader, "not_known", [randomUUID()])).toEqual({ ids: [] })
    expect(await inList(reader, "anything" as SiblingFollowUp, [randomUUID()])).toEqual({ error: "invalid" })
    expect(await inList(await signedIn(SEEDED_AGENT), "not_known", [randomUUID()])).toEqual({ error: "not_permitted" })
    const viewer = await createThrowawayStaff(["leads.view", "payments.view"])
    expect(await inList(await signedIn(viewer), "kept_ten", [randomUUID()])).toEqual({ ids: [] })
  })
})
