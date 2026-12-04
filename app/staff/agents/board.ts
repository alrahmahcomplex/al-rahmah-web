import { DEFAULT_ROWS, parseRows, type RowsPerPage } from "@/components/kit/rows"
import type { TagTone } from "@/components/kit/chips"
import { DAY, parsePage, parsePick, pickPasses, plain, sortBy, startsNameWord, UUID, writePick, type SortOf, type ValuePick } from "@/lib/list-board"
import type { AccountState, AgentInviteNote } from "@/lib/services/agent-invites"
import type { QueueClaim } from "@/lib/services/agent-email-claims"

// The Marketing Agents list's search, filters, sort and pages, worked out in
// the browser over every agent (#669, spec #666 decisions 9–14, prototype
// B1nQxzuAU68nMuy94osFze v8), as Applicants does. Pure, so the screen and its
// tests share one set of rules. The state lives in the address (q, reg,
// status, account, disc, apps, name, code, discount, applicants, import,
// sort, dir, page, rows, open), so a list can be shared and Back works. The
// older addresses (status=pending|approved|retired|all, account=…) still
// read as the same list.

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

export type SortKey = "registered" | "name" | "code" | "status" | "account" | "discount" | "applicants"
export type Sort = SortOf<SortKey>

export const DISCOUNT_CHOICES = [
  { value: "standard", label: "Standard" },
  { value: "own", label: "Own amount" },
] as const
export const APPLICANT_CHOICES = [
  { value: "has", label: "Has applicants" },
  { value: "none", label: "None yet" },
] as const

export type BoardState = {
  q: string
  // "YYYY-MM-DD" registered on that day, or "".
  reg: string
  // Any of these; [] for every status but Retired.
  status: StatusTag[]
  account: AccountKind[]
  disc: "" | "standard" | "own"
  apps: "" | "has" | "none"
  // The tick-box value lists of the Agent, Code, Discount and Applicants columns.
  name: ValuePick | null
  code: ValuePick | null
  discount: ValuePick | null
  applicants: ValuePick | null
  // One import's agents, from the Import page or the audit.
  importBatch: string | null
  // null: newest registration first.
  sort: Sort | null
  page: number
  rows: RowsPerPage
  // The agent whose sheet is open.
  open: string | null
}

export const EMPTY_BOARD: BoardState = {
  q: "",
  reg: "",
  status: [],
  account: [],
  disc: "",
  apps: "",
  name: null,
  code: null,
  discount: null,
  applicants: null,
  importBatch: null,
  sort: null,
  page: 1,
  rows: DEFAULT_ROWS,
  open: null,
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

// ---------- filters ----------

export type FilterKey = "reg" | "status" | "account" | "disc" | "apps" | "name" | "code" | "discount" | "applicants"

// Each value column's value of a row, as its tick-box list holds it.
export const VALUE_OF: Record<"name" | "code" | "discount" | "applicants", (row: AgentRow) => string> = {
  name: (row) => row.fullName,
  code: (row) => row.code,
  discount: (row) => String(row.discount),
  applicants: (row) => String(row.leadCount),
}

/** Whether a row passes the search and every filter, leaving out `skip` (for that filter's own list or counts). */
export function passes(row: AgentRow, state: BoardState, terms: readonly string[], skip?: FilterKey): boolean {
  // Retired records show only when Retired is picked.
  if (skip !== "status" && (state.status.length > 0 ? !state.status.includes(row.tag) : row.retired)) return false
  if (skip !== "account" && state.account.length > 0 && !(row.account && state.account.includes(row.account))) return false
  if (skip !== "disc" && state.disc && (state.disc === "own") !== (row.ownDiscount !== null)) return false
  if (skip !== "apps" && state.apps && (state.apps === "has") !== row.leadCount > 0) return false
  if (skip !== "reg" && state.reg && row.registeredOn !== state.reg) return false
  for (const key of ["name", "code", "discount", "applicants"] as const) {
    if (skip !== key && !pickPasses(state[key], VALUE_OF[key](row))) return false
  }
  if (state.importBatch && row.importBatchId !== state.importBatch) return false
  return matchesAgent(row, terms)
}

/** Whether anything narrows the list. */
export function narrowed(state: BoardState): boolean {
  return (
    state.q.trim() !== "" ||
    state.reg !== "" ||
    state.status.length > 0 ||
    state.account.length > 0 ||
    state.disc !== "" ||
    state.apps !== "" ||
    state.name !== null ||
    state.code !== null ||
    state.discount !== null ||
    state.applicants !== null ||
    state.importBatch !== null
  )
}

// ---------- sort ----------

const SORT_VALUE: Record<SortKey, (row: AgentRow) => string | number | null> = {
  registered: (row) => row.registeredAt,
  name: (row) => plain(row.fullName).trim(),
  code: (row) => row.code,
  status: (row) => row.tag,
  account: (row) => (row.account ? ACCOUNT_TAG[row.account].label : null),
  discount: (row) => row.discount,
  applicants: (row) => row.leadCount,
}

const newestFirst = (a: AgentRow, b: AgentRow) => (a.registeredAt === b.registeredAt ? b.id.localeCompare(a.id) : a.registeredAt < b.registeredAt ? 1 : -1)

/** The rows in the chosen order; with no sort, the newest registration first. Empty values go last either way. */
export function sortRows(rows: readonly AgentRow[], sort: Sort | null): AgentRow[] {
  return sortBy(rows, sort, SORT_VALUE, newestFirst)
}

// ---------- the address ----------

type Params = { get(name: string): string | null; getAll(name: string): string[] }

const STATUS_PARAM: Record<StatusTag, string> = { Pending: "pending", Approved: "approved", "Switched off": "switched-off", Retired: "retired" }
const ACCOUNT_PARAM: Record<AccountKind, string> = {
  not_invited: "not-invited",
  failed: "failed",
  invited: "invited",
  expired: "expired",
  claim: "claim",
  joined: "joined",
  no_email: "no-email",
}
// The account filters of the list before #669, read as the kinds they named.
const OLD_ACCOUNT: Record<string, AccountKind[]> = {
  "awaiting-confirmation": ["claim"],
  "no-account": ["no_email", "not_invited", "failed", "expired", "invited"],
  // A failed send leaves the old account state as it was, so these lists held the failed ones too.
  "invite-not-sent": ["not_invited", "failed"],
  "link-expired": ["expired", "failed"],
}
const SORT_KEYS: readonly SortKey[] = ["registered", "name", "code", "status", "account", "discount", "applicants"]
const listOf = (param: string | null) => (param ?? "").split(",").filter(Boolean)

/**
 * What the address asks of the list. Anything unreadable means no filter, the
 * list's own order and the first page. With no rows in the address, `rows` is
 * what this computer last picked (its cookie), or 50.
 */
export function parseBoard(params: Params, rows: RowsPerPage = DEFAULT_ROWS): BoardState {
  const statuses = listOf(params.get("status"))
  const accounts = listOf(params.get("account")).flatMap((each) => OLD_ACCOUNT[each] ?? ACCOUNT_KINDS.filter((kind) => ACCOUNT_PARAM[kind] === each))
  const sortKey = params.get("sort") as SortKey | null
  const dir = params.get("dir")
  const open = params.get("open")
  const batch = params.get("import")
  const disc = params.get("disc")
  const apps = params.get("apps")
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    reg: DAY.test(params.get("reg") ?? "") ? params.get("reg")! : "",
    // An old account link (before #669) set the account in place of the status it carried.
    status: listOf(params.get("account")).some((each) => each in OLD_ACCOUNT) ? [] : STATUS_TAGS.filter((tag) => statuses.includes(STATUS_PARAM[tag])),
    account: ACCOUNT_KINDS.filter((kind) => accounts.includes(kind)),
    disc: disc === "standard" || disc === "own" ? disc : "",
    apps: apps === "has" || apps === "none" ? apps : "",
    name: parsePick(params, "name"),
    code: parsePick(params, "code"),
    discount: parsePick(params, "discount"),
    applicants: parsePick(params, "applicants"),
    importBatch: batch && UUID.test(batch) ? batch.toLowerCase() : null,
    sort: sortKey && SORT_KEYS.includes(sortKey) && (dir === "asc" || dir === "desc") ? { key: sortKey, dir } : null,
    page: parsePage(params.get("page")),
    rows: parseRows(params.get("rows")) ?? rows,
    open: open && UUID.test(open) ? open.toLowerCase() : null,
  }
}

/**
 * The address's query for a list: defaults are left out. Rows per page is
 * left out only when it equals `remembered`; null always writes it.
 */
export function boardQuery(state: BoardState, remembered: RowsPerPage | null = DEFAULT_ROWS): URLSearchParams {
  const params = new URLSearchParams()
  if (state.q.trim()) params.set("q", state.q)
  if (state.reg) params.set("reg", state.reg)
  if (state.status.length > 0) params.set("status", STATUS_TAGS.filter((tag) => state.status.includes(tag)).map((tag) => STATUS_PARAM[tag]).join(","))
  if (state.account.length > 0) params.set("account", ACCOUNT_KINDS.filter((kind) => state.account.includes(kind)).map((kind) => ACCOUNT_PARAM[kind]).join(","))
  if (state.disc) params.set("disc", state.disc)
  if (state.apps) params.set("apps", state.apps)
  writePick(params, "name", state.name)
  writePick(params, "code", state.code)
  writePick(params, "discount", state.discount)
  writePick(params, "applicants", state.applicants)
  if (state.importBatch) params.set("import", state.importBatch)
  if (state.sort) {
    params.set("sort", state.sort.key)
    params.set("dir", state.sort.dir)
  }
  if (state.page > 1) params.set("page", String(state.page))
  if (state.rows !== remembered) params.set("rows", String(state.rows))
  if (state.open) params.set("open", state.open)
  return params
}

/** The Marketing Agents address for a list. */
export function agentsListHref(state: Partial<BoardState> = {}, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const query = boardQuery({ ...EMPTY_BOARD, ...state }, remembered).toString()
  return query ? `/staff/agents?${query}` : "/staff/agents"
}
