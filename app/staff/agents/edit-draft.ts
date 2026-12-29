import { followingCode } from "@/lib/agent-registration"
import { spacedPhone } from "@/lib/format"


// The Edit agent sheet's boxes (#669, spec #666 decisions 1–3), worked out
// here so the sheet and its tests share the rules: the boxes open filled,
// Save stays off until a box changes, and the code follows a corrected name
// (new initials, same number) until someone types in the Code box.

export type EditDraft = {
  fullName: string
  phone: string
  whatsapp: string
  email: string
  code: string
  // The Code box was typed in: it stops following the name.
  codeTyped: boolean
}

export type EditAgent = {
  fullName: string
  phone: string | null
  whatsapp: string | null
  email: string | null
  code: string
  // Applicants carry the code, so it can't change.
  leadCount: number
}

/** The boxes as they open: the record as it is. */
export function openDraft(agent: EditAgent): EditDraft {
  return {
    fullName: agent.fullName,
    phone: agent.phone ? spacedPhone(agent.phone) : "",
    whatsapp: agent.whatsapp ? spacedPhone(agent.whatsapp) : "",
    email: agent.email ?? "",
    code: agent.code,
    codeTyped: false,
  }
}

/** Whether the code may change: no applicant carries it. */
export const codeOpen = (agent: EditAgent) => agent.leadCount === 0

/** The name typed, in capitals; the code follows it while the Code box is untouched and open. */
export function typeName(draft: EditDraft, agent: EditAgent, typed: string): EditDraft {
  const fullName = typed.toUpperCase()
  if (draft.codeTyped || !codeOpen(agent)) return { ...draft, fullName }
  return { ...draft, fullName, code: followingCode(agent.code, fullName) }
}

/** A code typed in the Code box: it stops following the name. */
export function typeCode(draft: EditDraft, code: string): EditDraft {
  return { ...draft, code, codeTyped: true }
}

/**
 * The full name a save sends. The boxes show names in capitals; a name left as
 * shown keeps the record's own spelling, so a save of the mobile alone never
 * rewrites the name's case.
 */
export function nameToSend(draft: EditDraft, agent: { fullName: string; storedName: string }): string {
  const fullName = draft.fullName.trim().replace(/\s+/g, " ")
  return fullName === agent.fullName ? agent.storedName : fullName
}

/** Whether any box differs from the record, so Save can be pressed. */
export function draftChanged(draft: EditDraft, agent: EditAgent): boolean {
  const before = openDraft(agent)
  return (["fullName", "phone", "whatsapp", "email", "code"] as const).some((key) => draft[key].trim() !== before[key])
}

/** The line under an open Code box, and beside a new code in the table's Save check: whether it follows the name, and which code stops working. */
export function codeLine(draft: Pick<EditDraft, "code" | "codeTyped">, agent: Pick<EditAgent, "code">): string | null {
  if (draft.code.trim() === agent.code) return null
  return draft.codeTyped ? `${agent.code} stops working.` : `Follows the name. ${agent.code} stops working.`
}
