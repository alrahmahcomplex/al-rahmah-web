import { cache } from "react"

import { getLeadFollowUps } from "@/lib/services/follow-ups"
import { getLeadInterviews } from "@/lib/services/interviews"
import { getLeadFatherAndSchool } from "@/lib/services/lead-details"
import { getLeadFee } from "@/lib/services/lead-fees"
import { listNextStepFacts } from "@/lib/services/lead-next-steps"
import { getLeadReopenings } from "@/lib/services/reopening-requests"
import { getOpenLostSeat } from "@/lib/services/seat-calls"
import type { Permission } from "@/lib/permissions"
import { createClient } from "@/utils/supabase/server"

import { readSiblingGroup } from "./sibling-read"

// Reads the Next step, the closed-lead banner and the panels share, each
// made once per page render however many of them ask.
export const readInterviews = cache(async (leadId: string) => getLeadInterviews(await createClient(), leadId))
// What the lead's next step is worked out from, in one call (next-step-read.ts).
export const readNextStepFacts = cache(async (leadId: string) => listNextStepFacts(await createClient(), [leadId]))
export const readFee = cache(async (leadId: string) => getLeadFee(await createClient(), leadId))
export const readFollowUps = cache(async (leadId: string) => getLeadFollowUps(await createClient(), leadId))
export const readReopenings = cache(async (leadId: string) => getLeadReopenings(await createClient(), leadId))
export const readLostSeat = cache(async (leadId: string) => getOpenLostSeat(await createClient(), leadId))
export const readFatherAndSchool = cache(async (leadId: string) => getLeadFatherAndSchool(await createClient(), leadId))
// The permissions joined with commas, so one page render reads the group once.
export const readSiblingView = cache(async (leadId: string, permissions: string) =>
  readSiblingGroup(await createClient(), leadId, permissions.split(",") as Permission[]),
)
