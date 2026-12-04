import type { Permission } from "@/lib/permissions"
import type { DeleteError, DeleteItem, DeleteKind, DeletePreview } from "@/lib/services/record-delete"

import { shortLink } from "../_audit-words/record-deleted"

// The words of the delete sheet (#648, prototype FEW1HMECDosyQwSExZUNBr v6),
// read from the database's preview. Amounts arrive only for staff who may
// view school-fee payments; a brother or sister in a school the caller can't
// see arrives with name, class and school only.

// Delete shows to staff who hold Delete records and can already reach the
// record (#644 decision 2).
const REACH: Record<DeleteKind, Permission> = {
  student: "leads.view",
  marketing_agent: "agents.approve",
  promo_code: "discount_codes.manage",
  fee_schedule: "payments.record",
  group_link: "group_links.manage",
}

export function mayDelete(permissions: readonly Permission[], kind: DeleteKind): boolean {
  return permissions.includes("records.delete") && permissions.includes(REACH[kind])
}

const WORD: Record<DeleteKind, string | null> = {
  student: null,
  marketing_agent: null,
  promo_code: "Promo code",
  fee_schedule: "Fee schedule",
  group_link: "WhatsApp group link",
}

// "ZAINAB JUMA HASSAN", "Promo code INSTA27", "Fee schedule 2029".
export function recordTitle(kind: DeleteKind, name: string): string {
  const word = WORD[kind]
  return word ? `${word} ${name}` : name
}

export const deleteTitle = (kind: DeleteKind, name: string) => `Delete ${recordTitle(kind, name)} for good?`
export const DELETE_HINT = "This can’t be undone."
export const AUDIT_NOTE = "Audit keeps one line: what it was, the reason, who deleted it and when."
export const REASON_HINT = "Kept in Audit."
export const REASON_PLACEHOLDER = "For example: entered twice"
export const REASON_MISSING = "Write the reason."
export const nameMismatch = (confirmText: string) => `Type the name as it shows: ${confirmText}.`
export const deletedToast = (kind: DeleteKind, name: string) => `${recordTitle(kind, name)} is deleted.`
export const alreadyDeletedToast = (kind: DeleteKind, name: string) => `${recordTitle(kind, name)} is already deleted.`

export function confirmLabel(kind: DeleteKind, confirmText: string): string {
  if (kind === "student") return "Type the student’s name to confirm"
  if (kind === "marketing_agent") return "Type the agent’s name to confirm"
  return `Type ${confirmText} to confirm`
}

// The typed confirmation, compared as the database does: case and spacing ignored.
export function confirmMatches(typed: string, confirmText: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toUpperCase()
  return norm(typed) === norm(confirmText)
}

// What the sheet says when the delete is refused. Null: the refusal shows on
// a field, or closes the sheet.
export function refusalMessage(kind: DeleteKind, name: string, error: DeleteError): string | null {
  switch (error) {
    case "busy":
      return `Someone is saving a change to ${kind === "student" ? "this family" : "this record"}. Nothing was deleted. Try again in a moment.`
    case "not_permitted":
      return "You can no longer delete records. Nothing was deleted."
    case "no_access":
      return `${name} is now in a school you can’t see. Nothing was deleted.`
    case "reason_required":
    case "reason_too_long":
    case "confirm_mismatch":
    case "already_deleted":
      return null
    case "not_found":
    case "unavailable":
      return `${recordTitle(kind, name)} could not be deleted. Try again in a moment.`
  }
}

// ---------------------------------------------------------------------------

const TANZANIA = "Africa/Dar_es_Salaam"
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TANZANIA })
const DATE_ONLY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

// A timestamp's day in Tanzania, or a YYYY-MM-DD date as it stands: "12 Nov 2026".
export function dayOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number)
    return DATE_ONLY.format(new Date(Date.UTC(y, m - 1, d)))
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : DAY.format(date)
}

export const tzs = (amount: number) => `TZS ${amount.toLocaleString("en-US")}`

export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
const str = (value: unknown) => (typeof value === "string" ? value : null)
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null)
const count = (item: DeleteItem | undefined) => num(item?.count) ?? 0
const find = (list: DeleteItem[], item: string) => list.find((line) => line.item === item)

const SCHOOL: Record<string, string> = { primary: "Primary school", secondary: "Secondary school" }
const PROMO_STATE: Record<string, string> = { active: "Active", paused: "Paused", ended: "Ended", expired: "Expired" }

export type DeleteRow = {
  label: string
  value: string
  // The small line under the value; `bad` draws it red (money and fees that change).
  note?: { text: string; bad?: boolean }
}

export type DeleteSheetWords = {
  // The first body line, which tells two records apart.
  identity: string
  // A gentler action, where one exists.
  gentler: string | null
  rows: DeleteRow[]
}

export function sheetWords(preview: DeletePreview): DeleteSheetWords {
  switch (preview.kind) {
    case "student":
      return studentWords(preview)
    case "marketing_agent":
      return agentWords(preview)
    case "promo_code":
      return promoWords(preview)
    case "fee_schedule":
      return feeWords(preview)
    case "group_link":
      return groupWords(preview)
  }
}

function studentWords({ identity: id, deleted, kept }: DeletePreview): DeleteSheetWords {
  const current = id.current_student === true
  const status = current ? "Current student" : (str(id.closure) ?? str(id.status))
  const entered = dayOf(id.entered_on)
  const enteredBy = str(id.entered_by)
  const identity = [
    str(id.number),
    str(id.class),
    status,
    entered ? `Entered ${entered}${enteredBy ? ` by ${enteredBy}` : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const rows: DeleteRow[] = []
  const student = find(deleted, "student")
  const payments = find(deleted, "payments")
  const extras = [
    [num(student?.interviews) ?? 0, "interview"],
    [num(student?.follow_ups) ?? 0, "follow-up"],
    [num(student?.discount_requests) ?? 0, "discount request"],
    [num(student?.re_applications) ?? 0, "re-application"],
    [num(student?.invitations) ?? 0, "WhatsApp invitation"],
    [num(payments?.refunds) ?? 0, "refund"],
  ] as const
  rows.push({
    label: "Student",
    value: ["Details, history", ...extras.filter(([n]) => n > 0).map(([n, word]) => counted(n, word))].join(", "),
  })

  const paid = num(payments?.count) ?? 0
  const total = num(payments?.total)
  rows.push(
    paid === 0
      ? { label: "Payments", value: "None" }
      : total === null
        ? { label: "Payments", value: counted(paid, "payment"), note: { text: "Reports and totals drop", bad: true } }
        : {
            label: "Payments",
            value: `${counted(paid, "payment")} · ${tzs(total)}`,
            note: { text: "Reports and totals drop by this amount", bad: true },
          },
  )

  const seat = find(deleted, "seat")
  if (!seat) rows.push({ label: "Seat", value: "None yet" })
  else if (seat.waiting === true) {
    rows.push({ label: "Seat", value: `Waiting for a seat in ${str(seat.class) ?? "the class"}`, note: { text: "Leaves the waiting list" } })
  } else {
    rows.push({
      label: "Seat",
      value: [str(seat.class), str(seat.stream_label)].filter(Boolean).join(" "),
      note: { text: "Goes to the next child waiting" },
    })
  }

  const code = find(deleted, "code")
  if (code) {
    const holder = str(code.holder_name)
    if (code.holder_kind === "promo") {
      rows.push({
        label: "Promo code",
        value: [str(code.code), holder].filter(Boolean).join(" "),
        note: { text: "This student leaves the code’s count" },
      })
    } else {
      rows.push({
        label: "Agent",
        value: [str(code.code), holder].filter(Boolean).join(" "),
        note: holder ? { text: "This student leaves the agent’s count" } : undefined,
      })
    }
  }

  for (const sibling of kept.filter((line) => line.item === "sibling")) rows.push(siblingRow(sibling))

  const goes = find(deleted, "custodian")
  const stays = find(kept, "custodian")
  if (goes) rows.push({ label: "Custodian", value: str(goes.name) ?? "", note: { text: "Deleted too: no other child on file" } })
  else if (stays) {
    const children = Array.isArray(stays.children) ? stays.children.filter((c): c is string => typeof c === "string").map(firstName) : []
    rows.push({ label: "Custodian", value: str(stays.name) ?? "", note: children.length ? { text: `Kept: custodian of ${joinAnd(children)}` } : undefined })
  }

  return { identity, gentler: current ? "To keep the record, use Remove from the year instead." : null, rows }
}

function joinAnd(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`
}

// A brother or sister who stays, and what happens to their fee. The first
// name stands in for His or Her: the preview carries no gender, and a child
// in a hidden school shows name, class and school only.
function siblingRow(sibling: DeleteItem): DeleteRow {
  const name = str(sibling.name) ?? ""
  const first = firstName(name)
  if (sibling.hidden === true) {
    const school = SCHOOL[str(sibling.school) ?? ""] ?? "Other school"
    return {
      label: "Sibling group",
      value: `${name}${str(sibling.class) ? ` · ${str(sibling.class)}` : ""} stays`,
      note: { text: `${first}’s fee may change. ${school} staff see it.` },
    }
  }
  const before = num(sibling.fee_before)
  const after = num(sibling.fee_after)
  if (sibling.fee_changes !== true) return { label: "Sibling group", value: `${name} stays`, note: { text: `${first}’s fee doesn’t change` } }
  const text =
    before !== null && after !== null
      ? `${first}’s fee goes from ${tzs(before)} to ${tzs(after)}`
      : `${first}’s fee changes`
  return { label: "Sibling group", value: `${name} stays`, note: { text, bad: true } }
}

function agentWords({ name, identity: id, deleted, kept }: DeletePreview): DeleteSheetWords {
  const code = str(id.code) ?? ""
  const retired = id.retired === true
  const students = num(id.students) ?? 0
  const status = retired ? "Retired" : id.switched_off === true ? "Switched off" : (str(id.status) ?? "")
  const registered = dayOf(id.registered_at)
  const identity = [
    code,
    status,
    students > 0 ? counted(students, "student") : null,
    registered ? `${id.status === "Approved" ? "Joined" : "Signed up"} ${registered}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const records = count(find(deleted, "agent"))
  const signIns = count(find(deleted, "sign_in"))
  const keep = count(find(kept, "students"))
  const rows: DeleteRow[] = [
    {
      label: "Agent",
      value: records > 1 ? `${counted(records, "record")} with ${code}, their details and history` : "Details, history",
    },
    signIns > 0
      ? { label: "Sign-in", value: "Deleted", note: { text: `${firstName(name)} can’t sign in to the agents site again` } }
      : { label: "Sign-in", value: retired ? "None" : "None yet" },
    keep > 0
      ? {
          label: "Students",
          value: `${keep.toLocaleString("en-US")} ${keep === 1 ? "keeps" : "keep"} ${code} and the discount they got`,
          note: { text: "The code is never given to another agent" },
        }
      : { label: "Students", value: "None" },
  ]
  return { identity, gentler: !retired && students > 0 ? "To keep their history, Retire them instead." : null, rows }
}

function promoWords({ identity: id, kept }: DeletePreview): DeleteSheetWords {
  const code = str(id.code) ?? ""
  const state = str(id.status) ?? ""
  const students = num(id.students) ?? 0
  const amount = num(id.amount)
  const created = dayOf(id.created_at)
  const identity = [
    code,
    PROMO_STATE[state] ?? state,
    amount !== null ? `${tzs(amount)} off` : null,
    students > 0 ? counted(students, "student") : "no students",
    created ? `Created ${created}` : null,
  ]
    .filter(Boolean)
    .join(" · ")
  const keep = count(find(kept, "students"))
  return {
    identity,
    gentler: state === "active" ? "To stop new students using it, End it instead." : null,
    rows: [
      { label: "Promo code", value: "Name, amount, history" },
      keep > 0
        ? {
            label: "Students",
            value: `${keep.toLocaleString("en-US")} ${keep === 1 ? "keeps" : "keep"} ${code} and the discount they got`,
            note: { text: `${code} can’t be created again` },
          }
        : { label: "Students", value: "None" },
    ],
  }
}

function feeWords({ name, identity: id, deleted }: DeletePreview): DeleteSheetWords {
  const bands = num(id.bands) ?? 0
  const created = dayOf(id.created_at)
  const setBy = str(id.set_by)
  const identity = [name, counted(bands, "band"), "Not used", created ? `Set ${created}${setBy ? ` by ${setBy}` : ""}` : null]
    .filter(Boolean)
    .join(" · ")
  const link = count(find(deleted, "group_link"))
  const streams = count(find(deleted, "streams"))
  const seats = count(find(deleted, "class_seats"))
  return {
    identity,
    gentler: null,
    rows: [
      { label: "Fee schedule", value: `${counted(bands, "band")} with their Day and Boarding fees, history` },
      { label: "WhatsApp group link", value: link > 0 ? `The ${name} link` : "None" },
      { label: "Students", value: "None" },
      { label: "Streams", value: streams > 0 ? counted(streams, "empty stream") : "None" },
      { label: "Class seats", value: seats > 0 ? `Seats set for ${counted(seats, "class", "classes")}` : "None" },
    ],
  }
}

function groupWords({ name, identity: id, kept }: DeletePreview): DeleteSheetWords {
  const url = str(id.url)
  const set = dayOf(id.set_at)
  const setBy = str(id.set_by)
  const identity = [name, url ? shortLink(url) : null, set ? `Set ${set}${setBy ? ` by ${setBy}` : ""}` : null]
    .filter(Boolean)
    .join(" · ")
  const invitations = count(find(kept, "invitations"))
  const students = count(find(kept, "students"))
  const rows: DeleteRow[] = [
    { label: "Link", value: `The ${name} link and its history` },
    { label: "Invitations sent", value: invitations > 0 ? `${invitations.toLocaleString("en-US")} stay on each student’s history` : "None" },
  ]
  if (students > 0) rows.push({ label: `Students in ${name}`, value: "Can’t be sent an invitation until a new link is set" })
  return { identity, gentler: null, rows }
}

// ---------------------------------------------------------------------------
// A Fee schedule in use: what uses its year.

const USED_BY: Record<string, [label: string, one: string, many?: string]> = {
  students: ["Students", "student"],
  re_applications: ["Re-applications", "re-application"],
  placed_or_waiting: ["Placed or waiting for a seat", "child", "children"],
  next_year_streams: ["Next year’s streams", "stream"],
  stream_requests: ["Stream requests", "request"],
  lost_seats: ["Lost seats", "lost seat"],
  seat_calls: ["Seat calls", "seat call"],
  invitations: ["WhatsApp invitations", "invitation"],
  interviews: ["Interviews", "interview"],
}

export const blockedTitle = (name: string) => `${recordTitle("fee_schedule", name)} can’t be deleted`
export const BLOCKED_HINT = "It’s in use. Change its amounts instead."

export function usedByRows(usedBy: DeleteItem[]): DeleteRow[] {
  return usedBy.flatMap((line) => {
    const n = count(line)
    const words = USED_BY[line.item]
    if (n <= 0 || !words) return []
    return [{ label: words[0], value: counted(n, words[1], words[2]) }]
  })
}
