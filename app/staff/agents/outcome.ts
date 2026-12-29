import { emailTakenMessage } from "@/lib/email-in-use"
import { localMobile, tzs } from "@/lib/format"
import { normalizeTanzanianMobile } from "@/lib/phone"
import { SAVE_LOST } from "@/lib/save"
import type { AgentEditError, AgentEditField } from "@/lib/services/agent-edit"
import type {
  AgentDraftField,
  AgentRef,
  AgentStatusAction,
  AgentStatusError,
  AgentStatusNote,
  ApproveAgentError,
  CreateAgentError,
  RecreateError,
} from "@/lib/services/marketing-agents"
import { tanzaniaDay } from "@/lib/school-calendar"

// What the Approve dialog is told after it asks.
export type ApproveOutcome = { status: "approved"; message: string } | { status: "refused"; message: string }

const REFUSED: Record<ApproveAgentError | "signed-out", string> = {
  forbidden: "You don't have permission to approve Marketing Agents.",
  "not-found": "This agent could not be found. Reload the page and try again.",
  "no-change": "This agent is already Approved. Reload the page to see who approved them.",
  unavailable: "The agent could not be approved just now. Try again in a moment.",
  "signed-out": "Your session has ended. Sign in again, then approve the agent.",
}

export function approveOutcome(
  result: { ok: true } | { ok: false; error: ApproveAgentError | "signed-out" },
  agent: { fullName: string; code: string },
): ApproveOutcome {
  if (result.ok) return { status: "approved", message: `${agent.fullName} (${agent.code}) is Approved.` }
  return { status: "refused", message: REFUSED[result.error] }
}

// ---------------------------------------------------------------------------
// Switch off, Switch on and Retire (#187).
// ---------------------------------------------------------------------------

// The longest reason the database keeps (agent_status_changes.reason).
export const STATUS_REASON_MAX = 500

const ACTION_VERB: Record<AgentStatusAction, string> = {
  "switch-off": "Switch off",
  "switch-on": "Switch on",
  retire: "Retire",
}

const ACTION_DONE: Record<AgentStatusAction, string> = {
  "switch-off": "is switched off",
  "switch-on": "is switched on",
  retire: "is retired",
}

export function actionVerb(action: AgentStatusAction): string {
  return ACTION_VERB[action]
}

// What the action does, said before the Manager confirms.
export function actionEffect(action: AgentStatusAction, code: string): string {
  switch (action) {
    case "switch-off":
      return `Code ${code} stops giving the interview discount on every fee not yet Paid. Paid fees keep the amount paid. You can switch the agent back on.`
    case "switch-on":
      return `Code ${code} gives the interview discount again, if the agent is Approved, on every fee not yet Paid.`
    case "retire":
      return `Retiring is permanent. The record stays for history, code ${code} gives no discount, and the agent's phone is freed so they can be created again.`
  }
}

// "This changes the interview fee for N families not yet Paid."
export function feeImpactLine(count: number): string {
  return `This changes the interview fee for ${count} ${count === 1 ? "family" : "families"} not yet Paid.`
}

// The line staff and the Accountant read out to each family on the list. It
// names the code as families know it (Code ya Punguzo), never the agent, and
// the interview fee per child the change leaves.
export function familyLine(family: { feeNow: number; feeAfter: number }): string {
  const amount = tzs(family.feeAfter)
  return family.feeAfter < family.feeNow
    ? `Code ya punguzo mliyotumia inatoa punguzo tena. Ada ya usaili sasa ni ${amount} kwa kila mtoto.`
    : `Code ya punguzo mliyotumia haitoi punguzo kwa sasa. Ada ya usaili sasa ni ${amount} kwa kila mtoto.`
}

// When the change may or may not have been saved: the request or its answer
// was lost, or the reply could not be read.
export const STATUS_LOST =
  "The change could not be confirmed. Check your connection, reload the page and see whether the agent's status changed."

export type StatusOutcome = { status: "changed"; message: string } | { status: "refused"; message: string }

const STATUS_REFUSED: Record<AgentStatusError | "signed-out", string> = {
  forbidden: "You don't have permission to change a Marketing Agent's status.",
  "not-found": "This agent could not be found. Reload the page and try again.",
  retired: "This agent is retired, so nothing about them can change.",
  "no-change": "Someone already made this change. Reload the page to see the agent as they are now.",
  "invalid-reason": `Write a reason, up to ${STATUS_REASON_MAX} characters.`,
  unavailable: "The change could not be saved just now. Nothing was changed. Try again in a moment.",
  uncertain: STATUS_LOST,
  "signed-out": "Your session has ended. Sign in again, then try again.",
}

export function statusOutcome(
  result: { ok: true; data: { feeChangeCount: number } } | { ok: false; error: AgentStatusError | "signed-out" },
  action: AgentStatusAction,
  agent: { fullName: string; code: string },
): StatusOutcome {
  if (!result.ok) return { status: "refused", message: STATUS_REFUSED[result.error] }
  const count = result.data.feeChangeCount
  const fees = count === 0 ? "No interview fee changed." : `${count} ${count === 1 ? "family's" : "families'"} interview fee changed.`
  return { status: "changed", message: `${agent.fullName} (${agent.code}) ${ACTION_DONE[action]}. ${fees}` }
}

// The line under a retired or switched-off agent's status: "Retired by
// [name] on [date], replaced by [record]", the replacement only once a
// Recreate names one. Null for an agent who is neither.
export function statusChangeLine(agent: {
  retiredAt: string | null
  switchedOffAt: string | null
  statusChange: AgentStatusNote | null
}): string | null {
  const note = agent.statusChange
  const when = agent.retiredAt ?? agent.switchedOffAt
  if (!when) return null
  const by = note?.changedBy ? ` by ${note.changedBy}` : ""
  const on = ` on ${tanzaniaDay(when)}`
  if (!agent.retiredAt) return `Switched off${by}${on}`
  const replaced = note?.replacedBy ? `, replaced by ${note.replacedBy.fullName} (${note.replacedBy.code})` : ""
  return `Retired${by}${on}${replaced}`
}

// The line under an agent whose sign-in was removed and who hasn't joined
// since (#503, v58 R3, O-N59): "Not joined · sign-in removed 22 Nov 2026 by
// [name]".
export function removedLine(removed: { removedAt: string; removedBy: string | null }): string {
  return `Not joined · sign-in removed ${tanzaniaDay(removed.removedAt)}${removed.removedBy ? ` by ${removed.removedBy}` : ""}`
}

// ---------------------------------------------------------------------------
// Creating an agent, and Recreate (#189).
// ---------------------------------------------------------------------------

// Where the Manager opens an agent's record: the list, searched for the code; a retired record among the Retired.
export function agentRecordHref(code: string, retired = false): string {
  return `/staff/agents?${new URLSearchParams(retired ? { q: code, status: "retired" } : { q: code }).toString()}`
}

// "This number already belongs to [name], [code], [status]".
export function phoneTakenLine(agent: AgentRef): string {
  return `This number already belongs to ${agent.fullName}, ${agent.code}, ${agent.state}`
}

export function codeTakenLine(agent: AgentRef): string {
  return `This code already belongs to ${agent.fullName}, ${agent.code}, ${agent.state}`
}

function students(count: number): string {
  return `${count} ${count === 1 ? "student" : "students"}`
}

// "This code belonged to retired record [name]. N students carry it."
export function retiredCodeLine(agent: { fullName: string }, studentCount: number): string {
  return `This code belonged to retired record ${agent.fullName}. ${students(studentCount)} ${studentCount === 1 ? "carries" : "carry"} it.`
}

// The tick the Manager gives before a Recreate.
export function samePersonLabel(code: string, studentCount: number): string {
  return `This is the same person. The ${students(studentCount)} carrying ${code} move to the new record.`
}

export const FIELD_LABELS: Record<AgentDraftField, string> = {
  full_name: "Full name",
  phone: "Mobile",
  whatsapp: "WhatsApp",
  email: "Email",
  code: "Existing code",
}

const FIELD_HINTS: Record<AgentDraftField, string> = {
  full_name: "Write the agent's full name, 2 to 100 characters.",
  phone: "Write a Tanzanian mobile number, such as 0712 345 678.",
  whatsapp: "Write the WhatsApp number as a Tanzanian mobile, or leave it empty.",
  email: "Write a whole email address, such as name@example.com, or leave it empty.",
  code: "A code is 3 letters, a hyphen and 3 numbers, like ABC-123. Leave it empty to make a new one.",
}

export const AGENT_LOST = "The agent could not be confirmed as saved. Check your connection, reload the page and search for the agent's phone before trying again."

// A Promo code holds the code: there is no agent record to name.
export const PROMO_CODE_TAKEN = "A Promo code already uses this code."

const CREATE_REFUSED: Record<Exclude<CreateAgentError["kind"], "invalid" | "email-taken" | "promo-code-taken"> | "signed-out", string> = {
  forbidden: "You don't have permission to add Marketing Agents.",
  unavailable: "The agent could not be checked just now. Nothing was saved. Try again in a moment.",
  uncertain: AGENT_LOST,
  "signed-out": "Your session has ended. Sign in again, then add the agent.",
}

export type DraftRefusal = { message: string; field?: AgentDraftField }

export function createRefusal(error: CreateAgentError | { kind: "signed-out" }): DraftRefusal {
  if (error.kind === "invalid") return { message: FIELD_HINTS[error.field], field: error.field }
  if (error.kind === "email-taken") return { message: emailTakenMessage(error), field: "email" }
  if (error.kind === "promo-code-taken") return { message: PROMO_CODE_TAKEN, field: "code" }
  return { message: CREATE_REFUSED[error.kind] }
}

export function createdMessage(agent: { fullName: string; code: string }): string {
  return `${agent.fullName} (${agent.code}) is added and Approved.`
}

const RECREATE_REFUSED: Record<Exclude<RecreateError["kind"], "invalid" | "phone-taken" | "email-taken"> | "signed-out", string> = {
  forbidden: "You don't have permission to recreate a Marketing Agent.",
  "not-found": "This agent could not be found. Reload the page and try again.",
  retired: "This record can't be recreated: its code already belongs to a current agent. Reload the page to see the agents as they are now.",
  unavailable: "The record could not be read just now. Try again in a moment.",
  uncertain: "The Recreate could not be confirmed. Check your connection, reload the page and see whether the agent was recreated.",
  "signed-out": "Your session has ended. Sign in again, then try again.",
}

export function recreateRefusal(error: RecreateError | { kind: "signed-out" }): DraftRefusal {
  if (error.kind === "invalid") {
    if (error.field === "reason") return { message: `Write a reason, up to ${STATUS_REASON_MAX} characters.` }
    return { message: FIELD_HINTS[error.field], field: error.field }
  }
  if (error.kind === "phone-taken") return { message: `${phoneTakenLine(error.agent)}. Nothing was changed.`, field: "phone" }
  if (error.kind === "email-taken") return { message: emailTakenMessage(error), field: "email" }
  return { message: RECREATE_REFUSED[error.kind] }
}

export function recreatedMessage(result: { agent: { fullName: string; code: string }; studentCount: number; feeChangeCount: number }): string {
  const count = result.feeChangeCount
  const fees = count === 0 ? "No interview fee changed." : `${count} ${count === 1 ? "family's" : "families'"} interview fee changed.`
  return `${result.agent.fullName} (${result.agent.code}) is recreated. ${students(result.studentCount)} ${result.studentCount === 1 ? "keeps" : "keep"} the code. ${fees}`
}

// ---------------------------------------------------------------------------
// Edit agent (#668): the words the sheet shows on Save, as prototype v8 has
// them. Each names the box it belongs under.
// ---------------------------------------------------------------------------

export type EditRefusal = { message: string; field?: AgentEditField }

export const EDIT_FIELD_HINTS: Record<AgentEditField, string> = {
  full_name: "Type the full name.",
  phone: "A mobile is 10 numbers, starting 07 or 06.",
  whatsapp: "A WhatsApp number is 10 numbers, starting 07 or 06.",
  email: "Check the email: it needs an @ and a dot.",
  code: "A code is 3 letters, a hyphen and 3 numbers.",
}

// The code box's locked reason: "3 applicants carry this code, so it stays."
export function codeCarriedLine(students: number): string {
  return students === 1 ? "1 applicant carries this code, so it stays." : `${students} applicants carry this code, so it stays.`
}

// What a new mobile does to an agent who signs in with it: under the Mobile box, and in the table's Save check (#822).
export const MOBILE_MOVES = "They sign in with this number. After saving, they use the new one."

// Why the table's Code cell is locked (#822).
export const CODE_ON_STUDENTS = "This code is on students already."

// The code box's locked reason for a Recreated agent (#673 review).
export const CODE_RECREATED = "This code is on an earlier record of this agent, so it stays."
export const EMAIL_LOCKED = "Only the agent can change this now."
export const RETIRED_CODE = "That code was used before and can’t be given again."

// A mobile as staff type it: 0712 000 118.
function typedMobile(typed: string): string {
  const stored = normalizeTanzanianMobile(typed)
  return stored ? localMobile(stored) : typed.trim()
}

const EDIT_REFUSED: Record<"forbidden" | "not-found" | "retired" | "no-change" | "uncertain" | "signed-out", string> = {
  forbidden: "You don't have permission to edit Marketing Agents.",
  "not-found": "This agent could not be found. Reload the page and try again.",
  retired: "A retired agent can't be edited.",
  "no-change": "Nothing changed.",
  uncertain: SAVE_LOST,
  "signed-out": "Your session has ended. Sign in again, then try again.",
}

export function editRefusal(error: AgentEditError | { kind: "signed-out" }): EditRefusal {
  switch (error.kind) {
    case "invalid":
      return { message: EDIT_FIELD_HINTS[error.field], field: error.field }
    case "phone-taken":
      return { message: `${typedMobile(error.phone)} belongs to another agent.`, field: "phone" }
    case "code-carried":
      return { message: codeCarriedLine(error.students), field: "code" }
    case "code-recreated":
      return { message: CODE_RECREATED, field: "code" }
    case "code-taken":
      return { message: error.holder ? `${error.code} belongs to ${error.holder}.` : PROMO_CODE_TAKEN, field: "code" }
    case "retired-code":
      return { message: RETIRED_CODE, field: "code" }
    case "email-locked":
      return { message: EMAIL_LOCKED, field: "email" }
    case "email-taken":
      return { message: emailTakenMessage(error), field: "email" }
    default:
      return { message: EDIT_REFUSED[error.kind] }
  }
}

// The toast after a save: "Saved." or "Saved. New code SKO-041."
export function editedMessage(result: { changed: readonly string[]; agent: { code: string } }): string {
  return result.changed.includes("code") ? `Saved. New code ${result.agent.code}.` : "Saved."
}
