"use client"

import { useSearchParams } from "next/navigation"
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import {
  ButtonLink,
  Card,
  ChipPanel,
  ChipPicker,
  ChoicesPanel,
  ColumnHeader,
  DatePanel,
  EmptyState,
  FilterGroupsMenu,
  Highlight,
  ListFoot,
  Note,
  PageHeader,
  parseRows,
  RowsChip,
  SearchField,
  StickyTools,
  Table,
  Tag,
  TextLink,
  ValuePanel,
  type FilterChoice,
  type RowsPerPage,
  type TableColumn,
} from "@/components/kit"
import { listedValues, nameMarks, nextSort, pageCount, pageKeeping, pageOf, pickedValues, pickFrom, pickWords, searchTerms } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"

import { LIST_ROWS_COOKIE, readCookie, sidebarCookie } from "../shell-cookies"
import { AgentSheet } from "./agent-sheet"
import {
  ACCOUNT_KINDS,
  ACCOUNT_TAG,
  agentsListHref,
  APPLICANT_CHOICES,
  codeMarks,
  DISCOUNT_CHOICES,
  narrowed,
  parseBoard,
  passes,
  phoneMarks,
  sortRows,
  STATUS_TAGS,
  STATUS_TONE,
  VALUE_OF,
  type AccountKind,
  type AgentRow,
  type BoardState,
  type FilterKey,
  type SortKey,
  type StatusTag,
} from "./board"
import { CreateAgent } from "./create-agent"
import { tzs } from "./discount-outcome"
import { SendInvites } from "./invite-batch"
import { displayPhone } from "./phone-shown"
import { StandardDiscountChange } from "./standard-discount-sheet"
import "../interviews/interviews.css"
import "./agents.css"

const MANY_HINT = "You can select multiple."
const STATUS_CHOICES: FilterChoice[] = STATUS_TAGS.map((tag) => ({ value: tag, label: tag }))
const ACCOUNT_CHOICES: FilterChoice[] = ACCOUNT_KINDS.map((kind) => ({ value: kind, label: ACCOUNT_TAG[kind].label }))

// What a sort button says the next press does.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const DATE_SORT_WORDS = { lowest: "oldest first", highest: "newest first", usual: "back to the newest first" }
const NUMBER_SORT_WORDS = { lowest: "lowest first", highest: "highest first", usual: "back to the newest first" }

// The columns filtered by the tick-box value list (#666 decision 12), and what "Filtered by" counts them as.
type ValueKey = "name" | "code" | "discount" | "applicants"
const VALUE_COLUMNS: Record<ValueKey, { label: string; noun: string; show?: (value: string) => string }> = {
  name: { label: "Agent", noun: "names" },
  code: { label: "Code", noun: "codes" },
  discount: { label: "Discount", noun: "amounts", show: (value) => tzs(Number(value)) },
  applicants: { label: "Applicants", noun: "numbers" },
}

/** What the Status box says: the one status picked, or how many. */
const statusSummary = (picked: readonly string[]) => (picked.length === 1 ? picked[0] : `${picked.length} statuses`)

// Told when the Rows chip saves a new rows per page in its cookie.
const rowsSaved = new Set<() => void>()
const onRowsSaved = (listener: () => void) => {
  rowsSaved.add(listener)
  return () => {
    rowsSaved.delete(listener)
  }
}

export type InviteBatchSetup = { batchLimit: number; budget: string | null; blocked: string | null }

/**
 * The Marketing Agents list (#669, spec #666 decisions 9–15, prototype
 * B1nQxzuAU68nMuy94osFze v8), built like Applicants: every agent, searched,
 * filtered, sorted and paged here as staff type. The state is the address,
 * written with replaceState; a row opens the agent's side sheet.
 */
export function AgentsBoard({
  rows,
  today,
  savedRows,
  canApprove,
  canDelete,
  canManageDiscounts,
  standard,
  accessOff,
  emailUnknown,
  claimsUnknown,
  importLabel,
  invites,
}: {
  rows: AgentRow[]
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  savedRows: RowsPerPage
  canApprove: boolean
  canDelete: boolean
  canManageDiscounts: boolean
  // Null when it couldn't be read.
  standard: { amount: number; agentsOnStandard: number } | null
  accessOff: boolean
  // The agents' emails and accounts couldn't be read.
  emailUnknown: boolean
  // The waiting email claims couldn't be read.
  claimsUnknown: boolean
  // What the "Filtered by" line says while the list shows one import's agents.
  importLabel: string | null
  invites: InviteBatchSetup
}) {
  const params = useSearchParams()
  const rowsHere = useSyncExternalStore(onRowsSaved, () => parseRows(readCookie(document.cookie, LIST_ROWS_COOKIE)) ?? savedRows, () => savedRows)
  const state = useMemo(() => parseBoard(params, rowsHere), [params, rowsHere])
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  const [changingStandard, setChangingStandard] = useState(false)

  const set = (changes: Partial<BoardState>) => {
    // A new search or filter starts at the first page.
    const page = "page" in changes ? changes.page! : changes.open !== undefined || changes.sort !== undefined ? state.page : 1
    window.history.replaceState(null, "", agentsListHref({ ...state, ...changes, page }, null))
  }

  const shown = useMemo(() => sortRows(rows.filter((row) => passes(row, state, terms)), state.sort), [rows, state, terms])
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)
  const setRows = (next: RowsPerPage) => {
    document.cookie = sidebarCookie(LIST_ROWS_COOKIE, String(next))
    set({ rows: next, page: pageKeeping(from, next) })
    rowsSaved.forEach((listener) => listener())
  }
  const count = (key: FilterKey, test: (row: AgentRow) => boolean) => rows.filter((row) => passes(row, state, terms, key) && test(row)).length

  const setStatus = (value: string[]) => set({ status: STATUS_TAGS.filter((tag) => value.includes(tag)) })
  const setAccount = (value: string[]) => set({ account: ACCOUNT_KINDS.filter((kind) => value.includes(kind)) })
  const pickedStatus: StatusTag[] = state.status
  const accountChoices = ACCOUNT_CHOICES.map((choice) => ({ ...choice, count: count("account", (row) => row.account === choice.value) }))

  // Each value column's list: the values of the rows the other filters leave, and any it has picked.
  const listed = (key: ValueKey) => listedValues(rows.filter((row) => passes(row, state, terms, key)).map(VALUE_OF[key]), state[key])
  const lists = { name: listed("name"), code: listed("code"), discount: listed("discount"), applicants: listed("applicants") }
  const wholes = useMemo(
    () => ({
      name: [...new Set(rows.map(VALUE_OF.name))],
      code: [...new Set(rows.map(VALUE_OF.code))],
      discount: [...new Set(rows.map(VALUE_OF.discount))],
      applicants: [...new Set(rows.map(VALUE_OF.applicants))],
    }),
    [rows],
  )
  const valueWords = (key: ValueKey) => {
    const column = VALUE_COLUMNS[key]
    const pick = state[key]
    return pick && `${column.label}: ${pickWords(pick, lists[key], column.noun, column.show)}`
  }
  const valuePanel = (key: ValueKey, clearLabel: string, close: () => void) => {
    const column = VALUE_COLUMNS[key]
    return (
      <ValuePanel
        label={column.label}
        values={lists[key]}
        value={pickedValues(state[key], lists[key])}
        onChange={(picked) => {
          const change: Partial<BoardState> = {}
          change[key] = pickFrom(picked, lists[key], wholes[key], state[key])
          set(change)
        }}
        show={key === "code" ? (value) => <span className="ag-mono">{value}</span> : column.show}
        text={column.show}
        clearLabel={clearLabel}
        onDone={close}
      />
    )
  }

  const clearFilters = () => {
    const cleared = {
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
    } satisfies Partial<BoardState>
    set(cleared)
  }
  const clearMenu = () => set({ account: [], disc: "", apps: "" })

  const menuWords = [
    state.account.length > 0 && ACCOUNT_KINDS.filter((kind) => state.account.includes(kind)).map((kind) => ACCOUNT_TAG[kind].label).join(", "),
    state.disc && DISCOUNT_CHOICES.find((each) => each.value === state.disc)?.label,
    state.apps && APPLICANT_CHOICES.find((each) => each.value === state.apps)?.label,
  ]
  const on = [
    state.reg && `Registered ${formatDate(state.reg)}`,
    pickedStatus.length > 0 && pickedStatus.join(", "),
    ...menuWords,
    valueWords("name"),
    valueWords("code"),
    valueWords("discount"),
    valueWords("applicants"),
    state.importBatch && (importLabel ?? "One import’s agents"),
  ].filter(Boolean) as string[]

  const sortOf = (key: SortKey) => (state.sort?.key === key ? state.sort.dir : null)
  const ariaSort = (key: SortKey) => {
    const dir = sortOf(key) ?? (state.sort === null && key === "registered" ? "desc" : null)
    return dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined
  }
  const header = (label: string, key: SortKey, filter: { on: boolean; wide?: boolean; draw: (close: () => void) => ReactNode }, sortWords: typeof NAME_SORT_WORDS) => (
    <ColumnHeader
      label={label}
      sort={sortOf(key)}
      onSort={() => set({ sort: nextSort(state.sort, key) })}
      filter={filter.draw}
      filterOn={filter.on}
      filterWide={filter.wide}
      sortWords={sortWords}
    />
  )

  // Fixed widths, so the headings never move; Agent takes the rest (prototype v8).
  const columns: TableColumn<AgentRow>[] = [
    {
      name: "Registered",
      width: 118,
      header: header(
        "Registered",
        "registered",
        {
          on: state.reg !== "",
          wide: true,
          draw: (close) => (
            <DatePanel
              value={state.reg}
              today={today}
              onPick={(day) => {
                set({ reg: day })
                close()
              }}
            />
          ),
        },
        DATE_SORT_WORDS,
      ),
      ariaSort: ariaSort("registered"),
      cell: (row) => <span className="ag-nowrap">{formatDate(row.registeredOn)}</span>,
    },
    {
      // The name, and the mobile under it; the whole row opens the sheet.
      name: "Agent",
      header: header("Agent", "name", { on: state.name !== null, draw: (close) => valuePanel("name", "Show every agent", close) }, NAME_SORT_WORDS),
      ariaSort: ariaSort("name"),
      rowHeader: true,
      cell: (row) => (
        <span className="iv-student">
          <span className="iv-student-top">
            <span className="iv-name" data-closed={row.retired ? "" : undefined}>
              <Highlight text={row.fullName} marks={nameMarks(row.fullName, terms)} />
            </span>
          </span>
          <span className="iv-adm">
            {row.phone ? <Highlight text={displayPhone(row.phone)} marks={phoneMarks(row, displayPhone(row.phone), terms)} /> : "No mobile"}
          </span>
        </span>
      ),
    },
    {
      name: "Code",
      width: 100,
      header: header("Code", "code", { on: state.code !== null, draw: (close) => valuePanel("code", "Show every code", close) }, NAME_SORT_WORDS),
      ariaSort: ariaSort("code"),
      cell: (row) => (
        <span className="ag-mono ag-nowrap">
          <Highlight text={row.code} marks={codeMarks(row, terms)} />
        </span>
      ),
    },
    {
      name: "Status",
      width: 124,
      header: header(
        "Status",
        "status",
        {
          on: state.status.length > 0,
          wide: true,
          draw: (close) => (
            <ChipPanel label="Status" hint={MANY_HINT} options={STATUS_CHOICES} value={state.status} onChange={setStatus} clearLabel="Every status but Retired" onDone={close} />
          ),
        },
        NAME_SORT_WORDS,
      ),
      ariaSort: ariaSort("status"),
      cell: (row) => <Tag tone={STATUS_TONE[row.tag]}>{row.tag}</Tag>,
    },
    {
      name: "Account",
      width: 150,
      header: header(
        "Account",
        "account",
        {
          on: state.account.length > 0,
          draw: (close) => (
            <ChoicesPanel label="Account" many options={accountChoices} value={state.account} onChange={setAccount} clearLabel="Clear the Account filter" onDone={close} />
          ),
        },
        NAME_SORT_WORDS,
      ),
      ariaSort: ariaSort("account"),
      cell: (row) =>
        row.account ? <Tag tone={ACCOUNT_TAG[row.account].tone}>{ACCOUNT_TAG[row.account].label}</Tag> : <span className="iv-quiet">None</span>,
    },
    {
      name: "Discount",
      width: 128,
      header: header(
        "Discount",
        "discount",
        {
          on: state.discount !== null,
          draw: (close) => (
            <>
              {standard && (
                <p className="ag-std">
                  <span>
                    Standard <b className="ag-num">{tzs(standard.amount)}</b>
                  </span>
                  {canManageDiscounts && (
                    <TextLink
                      onClick={() => {
                        close()
                        setChangingStandard(true)
                      }}
                      aria-label="Change the standard discount"
                    >
                      Change
                    </TextLink>
                  )}
                </p>
              )}
              {valuePanel("discount", "Show every amount", close)}
            </>
          ),
        },
        NUMBER_SORT_WORDS,
      ),
      ariaSort: ariaSort("discount"),
      cell: (row) => (
        <span className="ag-disc-cell">
          <span className="ag-num">{tzs(row.discount)}</span>
          {row.ownDiscount !== null && <small>Own</small>}
        </span>
      ),
    },
    {
      name: "Applicants",
      width: 116,
      align: "end",
      header: header("Applicants", "applicants", { on: state.applicants !== null, draw: (close) => valuePanel("applicants", "Show every number", close) }, NUMBER_SORT_WORDS),
      ariaSort: ariaSort("applicants"),
      cell: (row) => <span className="ag-num">{row.leadCount}</span>,
    },
  ]

  const openRow = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null
  const matching = narrowed(state)
  const search = state.q.trim()
  const total = rows.filter((row) => !row.retired).length

  return (
    <>
      <PageHeader
        title="Marketing Agents"
        count={total}
        countLabel={`${total} ${total === 1 ? "agent" : "agents"}`}
        actions={
          canApprove && (
            <>
              <ButtonLink href="/staff/agents/import" variant="ghost" icon="upload">
                Import
              </ButtonLink>
              <SendInvites
                importBatchId={state.importBatch}
                // As the batch picks them, within the import the list shows now.
                waiting={rows.filter((row) => row.batchable && (!state.importBatch || row.importBatchId === state.importBatch)).length}
                {...invites}
              />
              <CreateAgent />
            </>
          )
        }
      />
      <div className="iv-stack">
        {accessOff && (
          <Note tone="wait" role="alert">
            Agent access is off. No agent can sign up, claim a code, sign in or reset a password.
          </Note>
        )}
        {emailUnknown && (
          <Note tone="bad" role="alert">
            The agents&apos; emails and accounts could not be loaded, so Approve is off. Reload the page in a moment.
          </Note>
        )}
        <StickyTools>
          <div className="iv-toolbar">
            <SearchField
              value={state.q}
              onChange={(q) => set({ q })}
              label="Search agents by name, code or mobile"
              placeholder="Search a name, code or mobile"
              className="iv-search"
            />
            <ChipPicker
              label="Status"
              hint={MANY_HINT}
              options={STATUS_CHOICES}
              value={state.status}
              onChange={setStatus}
              summary={statusSummary}
              clearLabel="Every status but Retired"
            />
            <FilterGroupsMenu
              title="Filter agents by"
              onClear={clearMenu}
              groups={[
                {
                  key: "account",
                  label: "Account",
                  hint: MANY_HINT,
                  many: true,
                  look: "grid",
                  wideFirst: ACCOUNT_CHOICES.length + 1,
                  options: ACCOUNT_CHOICES,
                  value: state.account,
                  onChange: setAccount,
                },
                {
                  key: "disc",
                  label: "Discount",
                  look: "grid",
                  wideFirst: DISCOUNT_CHOICES.length + 1,
                  options: DISCOUNT_CHOICES,
                  value: state.disc,
                  onChange: (value) => set({ disc: value as BoardState["disc"] }),
                },
                {
                  key: "apps",
                  label: "Applicants",
                  look: "grid",
                  wideFirst: APPLICANT_CHOICES.length + 1,
                  options: APPLICANT_CHOICES,
                  value: state.apps,
                  onChange: (value) => set({ apps: value as BoardState["apps"] }),
                },
              ]}
            />
          </div>

          {on.length > 0 && (
            <p className="iv-fline">
              Filtered by <b>{on.join(" · ")}</b>
              <TextLink onClick={clearFilters}>Clear filters</TextLink>
            </p>
          )}
          <p className="sr-only" aria-live="polite">
            {matching ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : ""}
          </p>
        </StickyTools>

        <Card role={shown.length === 0 ? "status" : undefined}>
          <Table
            label="Marketing Agents"
            columns={columns}
            rows={pageRows}
            rowKey={(row) => row.id}
            onOpen={(row) => set({ open: row.id })}
            rowLabel={(row) => `${row.fullName}, ${row.code}: open the agent`}
            sticky
            compact
            minWidth={860}
            empty={
              <EmptyState
                illustration="search"
                title={
                  rows.length === 0
                    ? "No Marketing Agents have registered yet."
                    : search
                      ? `No agent matches “${search}”${on.length ? " with these filters." : "."}`
                      : "No agents match these filters."
                }
                hint={rows.length > 0 && search ? "Search a name, a code or a mobile." : undefined}
                action={
                  rows.length > 0 && (
                    <span className="iv-acts">
                      {search && <TextLink onClick={() => set({ q: "" })}>Clear the search</TextLink>}
                      {on.length > 0 && <TextLink onClick={clearFilters}>Clear filters</TextLink>}
                    </span>
                  )
                }
              />
            }
          />
        </Card>
        {shown.length > 0 && (
          <ListFoot
            summary={
              <>
                Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{shown.length}</b>{" "}
                {matching ? `matching ${shown.length === 1 ? "agent" : "agents"}` : shown.length === 1 ? "agent" : "agents"}
              </>
            }
            pagination={{
              label: "Agent pages",
              page,
              pageCount: pageCount(shown.length, state.rows),
              onPage: (each) => {
                set({ page: each })
                document.querySelector("[data-stage-scroll]")?.scrollTo({ top: 0 })
              },
              previousLabel: "Previous page",
              nextLabel: "Next page",
              pageLabel: (each) => `Page ${each}`,
            }}
          />
        )}
      </div>

      <AgentSheet
        agent={openRow}
        open={openRow !== null}
        onOpenChange={(next) => {
          if (!next) set({ open: null })
        }}
        canApprove={canApprove}
        canDelete={canDelete}
        canManageDiscounts={canManageDiscounts}
        standard={standard?.amount ?? null}
        emailUnknown={emailUnknown}
        claimsUnknown={claimsUnknown}
      />
      {standard && canManageDiscounts && (
        <StandardDiscountChange amount={standard.amount} agentsOnStandard={standard.agentsOnStandard} open={changingStandard} onOpenChange={setChangingStandard} />
      )}
    </>
  )
}

export type { AccountKind }
