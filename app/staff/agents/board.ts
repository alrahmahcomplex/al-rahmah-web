import { DEFAULT_ROWS, type RowsPerPage } from "@/components/kit/rows"
import type { TagTone } from "@/components/kit/chips"
import { spacedPhone, tzs } from "@/lib/format"
import { parsePick, pickPasses, plain, startsNameWord, UUID, writePick, type ValuePick } from "@/lib/list-board"
import type { AccountState, AgentInviteNote } from "@/lib/services/agent-invites"
import type { QueueClaim } from "@/lib/services/agent-email-claims"
import { startTable, tableQuery, type PageColumn, type TablePage, type TableState } from "@/lib/table-page"

// The Marketing Agents list on the standard table (#818): its columns, search
// and filters, worked out in the browser over every agent. Pure, so the
// screen, the files and their tests share one set of rules. The state lives in
// the address (q, reg, name, mobile, code, status, account, discount,
// applicants, import, sort, dir, page, rows, open), so a list can be shared and
// Back works. The addresses the list wrote before (#669) keep their rows; the
// ones that need rewriting go through `movedAddress`.

export const STATUS_TAGS = ["Pending", "Approved", "Switched off", "Retired"] as const
export type StatusTag = (typeof STATUS_TAGS)[number]

export const STATUS_TONE: Record<StatusTag, TagTone> = { Pending: "wait", Approved: "ok", "Switched off": "bad", Retired: "bad" }

// The Account column: where the agent's sign-in stands. A Pending agent has
// none, unless they typed an email to check; a retired record has none.
export const ACCOUNT_KINDS = ["not_invited", "failed", "invited", "expired", "claim", "joined", "no_email"] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]

export const ACCOUNT_TAG: Record<AccountKind, { label: string; tone?: TagTone }> = {
  not_invited: { label: "Not invited", tone: "line" },
  invited: { label: "Invite sent", tone: "line" },
  expired: { label: "Link expired", tone: "wait" },
  claim: { label: "Email to confirm", tone: "wait" },
  failed: { label: "Invite failed", tone: "bad" },
  joined: { label: "Joined", tone: "ok" },
  no_email: { label: "No email" },
}

// How long an invite link works (public.invite_link_lifetime()).
const LINK_LIFETIME_MS = 24 * 60 * 60 * 1000

/**
 * The agent's account kind from the database's account state and their
 * latest invite attempt. A switched-off agent's state says only that, so
 * their account is worked out from the same facts the state reads.
 */
/**
 * Whether Send invites would pick the agent, as start_agent_invite_batch does:
 * Approved and switched on (the tag), with no invite yet or only an expired
 * one. The account state is no_email without an email.
 */
export function batchable(tag: StatusTag, note: Pick<AgentInviteNote, "state"> | undefined): boolean {
  return tag === "Approved" && (note?.state === "invite_not_sent" || note?.state === "invite_expired")
}

export function accountKind(
  agent: { status: "Pending" | "Approved"; retired: boolean },
  note: AgentInviteNote | undefined,
  now: number = Date.now(),
): AccountKind | null {
  if (agent.retired || !note) return null
  const state: AccountState | null =
    note.state === "switched_off" ? switchedOffState(agent.status, note, now) : note.state === "retired" ? null : note.state
  switch (state) {
    case null:
      return null
    case "awaiting_confirmation":
      return "claim"
    case "joined":
      return "joined"
    case "no_email":
      return "no_email"
    default: {
      const last = note.lastAttempt
      if (last && last.result !== "sent" && (!note.sentAt || last.at > note.sentAt)) return "failed"
      return state === "invite_not_sent" ? "not_invited" : state === "invite_expired" ? "expired" : state === "invited" ? "invited" : null
    }
  }
}

function switchedOffState(status: "Pending" | "Approved", note: AgentInviteNote, now: number): AccountState | null {
  if (note.joined) return "joined"
  if (status !== "Approved") return null
  if (!note.email) return "no_email"
  if (!note.sentAt) return "invite_not_sent"
  return new Date(note.sentAt).getTime() <= now - LINK_LIFETIME_MS ? "invite_expired" : "invited"
}

export type AgentRow = {
  id: string
  // In capitals, as every name shows (owner rule); storedName is the record's own spelling, which Edit sends back unless the name changes.
  fullName: string
  storedName: string
  code: string
  // As stored, +255712000401; null for an agent an import made without one.
  phone: string | null
  whatsapp: string | null
  // The email on record (a joined agent's sign-in email); null when unread or none.
  email: string | null
  status: "Pending" | "Approved"
  tag: StatusTag
  retired: boolean
  switchedOff: boolean
  account: AccountKind | null
  // When the latest invite to the current email went out, and the latest failed attempt's time.
  sentAt: string | null
  failedAt: string | null
  joined: boolean
  // Whether an invite ever went to this email (Resend in place of Send).
  everSent: boolean
  // Whether Send invites would pick this agent: Approved, switched on, with an
  // email, and no invite yet or only an expired one (start_agent_invite_batch).
  batchable: boolean
  // When they registered (ISO), and that day in Tanzania, "YYYY-MM-DD".
  registeredAt: string
  registeredOn: string
  imported: boolean
  importBatchId: string | null
  approvedBy: string | null
  approvedAt: string | null
  // The own interview discount, or null on the standard; and the amount the code gives.
  ownDiscount: number | null
  discount: number
  leadCount: number
  // Quiet lines in the sheet: a code typed at sign-up and not used, the latest status change, a removed sign-in.
  notes: string[]
  // The email claims waiting on this agent, oldest first.
  claims: QueueClaim[]
}

// ---------- search ----------

const digits = (text: string) => text.replace(/\D/g, "")

// A typed number: digits, with only spaces, a plus or hyphens beside them.
function typedDigits(term: string): string | null {
  const d = digits(term)
  return d && d.length === term.replace(/[\s+-]/g, "").length ? d : null
}

// Where typed digits start the code's number, as typed or without its leading
// zeros ("41" finds SHO-041), or null.
function codeNumberAt(row: AgentRow, d: string): [number, number] | null {
  const number = digits(row.code)
  if (number.startsWith(d)) return [0, d.length]
  const zeros = number.length - number.replace(/^0+/, "").length
  const typed = d.replace(/^0+/, "")
  // Typed zeros stand for the number's own: "041" never finds SHO-410.
  if (d.length - typed.length > zeros) return null
  return typed && number.slice(zeros).startsWith(typed) ? [zeros, zeros + typed.length] : null
}

// What a typed number finds: up to three digits the start of the code's number, three or more the mobile's start.
function digitHit(row: AgentRow, term: string): "code" | "mobile" | null {
  const d = typedDigits(term)
  if (!d) return null
  if (d.length <= 3 && codeNumberAt(row, d) !== null) return "code"
  if (row.phone && d.length >= 3) {
    const full = digits(row.phone)
    if (full.startsWith(d) || full.slice(3).startsWith(d.replace(/^0/, ""))) return "mobile"
  }
  return null
}

/** Whether a typed word finds the agent: the start of a part of the name, the start of the code, or digits of the code's number or the mobile. */
function termHit(row: AgentRow, term: string): boolean {
  if (startsNameWord(row.fullName, term)) return true
  if (/^[a-z]/.test(term) && plain(row.code).startsWith(term)) return true
  return digitHit(row, term) !== null
}

// A mobile typed in groups ("0712 000 401") is one number: next-door words of digits join up.
function joinDigits(terms: readonly string[]): string[] {
  const joined: string[] = []
  for (const term of terms) {
    const last = joined.length - 1
    if (last >= 0 && typedDigits(joined[last]) && typedDigits(term)) joined[last] += term
    else joined.push(term)
  }
  return joined
}

export function matchesAgent(row: AgentRow, terms: readonly string[]): boolean {
  return joinDigits(terms).every((term) => termHit(row, term))
}

/** The stretch of the code the search matched. */
export function codeMarks(row: AgentRow, terms: readonly string[]): [number, number][] {
  for (const term of joinDigits(terms)) {
    if (/^[a-z]/.test(term) && plain(row.code).startsWith(term)) return [[0, term.length]]
    if (digitHit(row, term) === "code") {
      const at = row.code.indexOf("-") + 1
      const [from, to] = codeNumberAt(row, digits(term)) ?? [0, 0]
      return [[at + from, at + to]]
    }
  }
  return []
}

/** The stretch of the shown mobile the search matched, from its start. */
export function phoneMarks(row: AgentRow, shown: string, terms: readonly string[]): [number, number][] {
  for (const term of joinDigits(terms)) {
    if (digitHit(row, term) !== "mobile") continue
    let want = digits(term)
    if (!want.startsWith("255")) want = "255" + want.replace(/^0/, "")
    let count = 0
    let at = 0
    for (; at < shown.length && count < want.length; at++) if (/\d/.test(shown[at])) count++
    return [[0, at]]
  }
  return []
}

// ---------- the columns ----------

/** The statuses ticked when the page opens: every one but Retired. */
export const START_STATUSES = STATUS_TAGS.filter((tag) => tag !== "Retired")

export type ColumnKey = "registered" | "agent" | "mobile" | "code" | "status" | "account" | "discount" | "applicants"

// In the owner's order (#818). Each key is kept in the view cookie and in the
// record of an export (record_table_export), so it never changes. The params
// and codes are the ones the list's addresses have used since #669.
export const AGENT_COLUMNS: readonly PageColumn<AgentRow, ColumnKey>[] = [
  { key: "registered", label: "Registered", type: "date", value: (row) => row.registeredOn, sortValue: (row) => row.registeredAt, param: "reg", sortParam: "registered" },
  { key: "agent", label: "Agent", noun: "names", type: "text", value: (row) => row.fullName, param: "name", always: true },
  {
    key: "mobile",
    label: "Mobile",
    noun: "mobiles",
    type: "text",
    value: (row) => (row.phone ? spacedPhone(row.phone) : null),
    noneLabel: "No mobile",
    // Everyone on the page reads it; only staff who may export contacts take it away.
    needsToTakeOut: "leads.export",
  },
  { key: "code", label: "Code", noun: "codes", type: "text", value: (row) => row.code },
  {
    key: "status",
    label: "Status",
    type: "choice",
    value: (row) => row.tag,
    options: STATUS_TAGS,
    codes: { Pending: "pending", Approved: "approved", "Switched off": "switched-off", Retired: "retired" } satisfies Record<StatusTag, string>,
    start: START_STATUSES,
    optionWords: (options) => (options.length === START_STATUSES.length && !options.includes("Retired") ? "Every status but Retired" : options.join(", ")),
  },
  {
    key: "account",
    label: "Account",
    type: "choice",
    value: (row) => (row.account ? ACCOUNT_TAG[row.account].label : null),
    options: ACCOUNT_KINDS.map((kind) => ACCOUNT_TAG[kind].label),
    codes: Object.fromEntries(ACCOUNT_KINDS.map((kind) => [ACCOUNT_TAG[kind].label, kind.replace("_", "-")])),
    noneLabel: "None",
    noneOption: "None",
  },
  { key: "discount", label: "Discount", noun: "amounts", type: "number", value: (row) => row.discount, written: (amount) => tzs(Number(amount)) },
  { key: "applicants", label: "Applicants", noun: "numbers", type: "number", value: (row) => row.leadCount },
]

/** The columns' names, by key, for the Activity log. */
export const AGENT_COLUMN_LABELS: Readonly<Record<string, string>> = Object.fromEntries(AGENT_COLUMNS.map(({ key, label }) => [key, label]))

/** The page as the standard table's shared parts take it (lib/table-page.ts, app/staff/_table). */
export const AGENTS_TABLE: TablePage<AgentRow, ColumnKey> = {
  key: "marketing-agents",
  title: "Marketing Agents",
  nouns: ["agent", "agents"],
  columns: AGENT_COLUMNS,
  matches: matchesAgent,
  // The newest registration first.
  order: (a, b) => (a.registeredAt === b.registeredAt ? b.id.localeCompare(a.id) : a.registeredAt < b.registeredAt ? 1 : -1),
  pageFilters: [
    {
      // One import's agents, from the Import page or Audit. Its file, day and person come from the database (import-name.ts).
      param: "import",
      read: (value) => (UUID.test(value) ? value.toLowerCase() : null),
      passes: (row, batch) => row.importBatchId === batch,
      words: () => "One import’s agents",
    },
  ],
}

// ---------- the address ----------

/** The Marketing Agents address for a list. */
export function agentsListHref(state: Partial<TableState> = {}, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const query = tableQuery(AGENTS_TABLE, { ...startTable(AGENTS_TABLE), ...state }, remembered).toString()
  return query ? `/staff/agents?${query}` : "/staff/agents"
}

// The account filters of the list before #669, as the accounts they named. A
// failed send left the old account state as it was, so those lists held the failed ones too.
const OLD_ACCOUNT: Readonly<Record<string, string>> = {
  "awaiting-confirmation": "claim",
  "no-account": "not-invited,failed,invited,expired,no-email",
  "invite-not-sent": "not-invited,failed",
  "link-expired": "failed,expired",
}
// The Applicants group the Filter menu had before #818: as the column's own
// filter says it, and as a pick, to join with one the link already holds.
const OLD_APPLICANTS: Readonly<Record<string, { alone: string; pick: ValuePick }>> = {
  has: { alone: "1..", pick: { keep: false, values: ["0"] } },
  none: { alone: "0", pick: { keep: true, values: ["0"] } },
}

/** The pick that passes only what both pass. */
function bothPicks(a: ValuePick, b: ValuePick): ValuePick {
  if (a.keep) return { keep: true, values: a.values.filter((value) => pickPasses(b, value)) }
  if (b.keep) return bothPicks(b, a)
  return { keep: false, values: [...new Set([...a.values, ...b.values])] }
}

/** Where an address the list wrote before now lives; null when it reads the same today. */
export function movedAddress(params: URLSearchParams): string | null {
  const next = new URLSearchParams(params)
  const account = OLD_ACCOUNT[params.get("account") ?? ""]
  if (account) {
    next.set("account", account)
    // An old account link set the account in place of the status it carried.
    next.delete("status")
  }
  const applicants = OLD_APPLICANTS[params.get("apps") ?? ""]
  const picked = parsePick(params, "applicants")
  if (applicants && picked) {
    for (const name of ["applicants", "applicants-not", "applicants-none"]) next.delete(name)
    writePick(next, "applicants", bothPicks(picked, applicants.pick))
  } else if (applicants) next.set("applicants", applicants.alone)
  next.delete("apps")
  if (next.toString() === params.toString()) return null
  return next.size > 0 ? `/staff/agents?${next}` : "/staff/agents"
}
