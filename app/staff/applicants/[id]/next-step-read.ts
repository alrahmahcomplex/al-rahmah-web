import { nextStep, type NextStep } from "@/lib/lead-next-step"
import { tanzaniaToday } from "@/lib/school-calendar"
import type { Lead } from "@/lib/services/leads"

import { readNextStepFacts } from "./lead-reads"

// The lead's next step (lib/lead-next-step), for the record's Next step card
// and the Applicants side sheet, from the one call the Applicants list makes
// for a whole page (lead_next_step_inputs, #415): the same inputs the lead's
// own reads give (tests/integration/lead-next-steps.test.ts), with the School
// fee only for staff who may view payments. Null when they can't be read, so
// the step can't be worked out.
export async function readNextStep(lead: Pick<Lead, "id">): Promise<NextStep | null> {
  const read = await readNextStepFacts(lead.id)
  const facts = read.ok ? read.data.get(lead.id) : undefined
  return facts ? nextStep({ ...facts, today: tanzaniaToday() }) : null
}
