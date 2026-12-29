"use client"

import { useRouter } from "next/navigation"
import { useMemo, useRef, useState } from "react"

import {
  askBeforeLeaving,
  ChangeView,
  CodeText,
  EditTableButton,
  EmptyState,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  NameCell,
  Note,
  PageHeader,
  type RowsPerPage,
  SearchField,
  StandardTable,
  type StandardColumn,
  TableStage,
  Tag,
  ToolsRow,
} from "@/components/kit"
import { tzs } from "@/lib/format"
import { nameMarks } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { orLost } from "@/lib/save"
import { formatDate } from "@/lib/school-calendar"
import type { CellValue } from "@/lib/table-board"
import type { FilterNames, SeenRows } from "@/lib/table-page"

import type { TableEditRules } from "../_table/table-edits"
import { TableMore, type MoreItem } from "../_table/table-more"
import { useTableEdits } from "../_table/use-table-edits"
import { useTableList, useTableState } from "../_table/use-table-page"
import { AgentSheet } from "./agent-sheet"
import { ACCOUNT_TAG, AGENT_COLUMNS, AGENTS_TABLE, agentsListHref, codeMarks, phoneMarks, STATUS_TONE, type AgentRow, type ColumnKey } from "./board"
import { afterEdit, blockedWhy, changeNote, changesOf, checkCell, isEditKey, parseCode, parseDiscount, parseMobile, tableAnswers, TOGETHER } from "./cells"
import { CreateAgent } from "./create-agent"
import { DISCOUNT_REASON_MAX } from "./discount-outcome"
import { readAgentSaveCheck, saveAgentTable } from "./edit-actions"
import { printAgents } from "./file-actions"
import { SendInvites } from "./invite-batch"
import { StandardDiscountChange } from "./standard-discount-sheet"
import "./agents.css"

// What a sort button says the next press does.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const DATE_SORT_WORDS = { lowest: "oldest first", highest: "newest first", usual: "back to the newest first" }
const NUMBER_SORT_WORDS = { lowest: "lowest first", highest: "highest first", usual: "back to the newest first" }

const quiet = (words: string) => <span className="kit-st-none">{words}</span>
// An amount being typed may not be one yet: it shows as typed, in red.
const amount = (value: CellValue) => (typeof value === "number" ? tzs(value) : (value ?? "–"))
const rowKey = (row: AgentRow) => row.id
const rowLabel = (row: AgentRow) => `${row.fullName}, ${row.code}: open the agent`

// What each person may change (#822), from today's permissions.
type EditRights = {
  // agents.approve: Agent, Mobile and Code, as in Edit agent.
  details: boolean
  // discount_codes.manage: Discount, as in the agent's discount sheet.
  discount: boolean
}

const mayEdit = (key: ColumnKey, rights: EditRights) => isEditKey(key) && (key === "discount" ? rights.discount : rights.details)

// What the shared edit mode (_table/use-table-edits.tsx) asks of this page.
const EDIT_RULES: TableEditRules<AgentRow> = {
  check: checkCell,
  afterEdit,
  together: TOGETHER,
  reason: { min: 1, max: DISCOUNT_REASON_MAX },
  named: (row) => ({ name: row.fullName, note: row.code }),
  beforeCheck: async (rows) => {
    const mobiles = rows.filter(({ changes }) => changes.mobile).map(({ row }) => row.id)
    const discounts = rows.flatMap(({ row, changes }) => (changes.discount ? [{ agentId: row.id, amount: Number(changes.discount.to) }] : []))
    const read = mobiles.length || discounts.length ? await orLost(() => readAgentSaveCheck({ mobiles, discounts }), null) : null
    const found = { movesSignIn: read?.movesSignIn ? new Set(read.movesSignIn) : null, fees: new Map(read?.fees) }
    return ({ row, changes }, key) => changeNote(row, key, changes, found)
  },
  save: async (rows, reason) => {
    const saved = await saveAgentTable(
      rows.map(({ row, changes }) => ({ agentId: row.id, changes: changesOf(changes) })),
      reason,
    )
    return saved.ok ? { ok: true, rows: tableAnswers(saved.rows) } : saved
  },
}

// Each column's look, beside its rules in board.ts. The widths are the first paint's, before the values are measured.
type Look = Omit<StandardColumn<AgentRow>, keyof (typeof AGENT_COLUMNS)[number]>

/** The Marketing Agents columns as the table draws them. */
function tableColumns(terms: readonly string[], today: string, rights: EditRights): (StandardColumn<AgentRow> & { key: ColumnKey })[] {
  const looks: Record<ColumnKey, Look> = {
    registered: {
      width: 124,
      sortWords: DATE_SORT_WORDS,
      dayBounds: { max: today },
      words: (row) => formatDate(row.registeredOn),
      cell: (row) => <span className="kit-nowrap">{formatDate(row.registeredOn)}</span>,
    },
    agent: {
      width: 236,
      frozen: true,
      sortWords: NAME_SORT_WORDS,
      cell: (row, value) => (value ? <NameCell name={<Highlight text={String(value)} marks={nameMarks(String(value), terms)} />} closed={row.retired} /> : quiet("–")),
    },
    mobile: {
      width: 156,
      sortWords: NUMBER_SORT_WORDS,
      parse: parseMobile,
      cell: (row, value) => {
        if (!value) return quiet("No mobile")
        const shown = String(value)
        return (
          <span className="kit-nowrap">
            <Highlight text={shown} marks={phoneMarks({ ...row, phone: shown }, shown, terms)} />
          </span>
        )
      },
    },
    code: {
      width: 100,
      sortWords: NAME_SORT_WORDS,
      parse: parseCode,
      cell: (row, value) =>
        value ? (
          <CodeText className="kit-nowrap">
            <Highlight text={String(value)} marks={codeMarks({ ...row, code: String(value) }, terms)} />
          </CodeText>
        ) : (
          quiet("–")
        ),
    },
    status: {
      width: 124,
      cell: (row) => <Tag tone={STATUS_TONE[row.tag]}>{row.tag}</Tag>,
    },
    account: {
      width: 150,
      noneLast: true,
      cell: (row) => (row.account ? <Tag tone={ACCOUNT_TAG[row.account].tone}>{ACCOUNT_TAG[row.account].label}</Tag> : quiet("None")),
    },
    discount: {
      width: 124,
      align: "end",
      money: true,
      placeholders: ["0", "50000"],
      parse: parseDiscount,
      words: (_, value) => amount(value),
      cell: (_, value) => amount(value),
    },
    applicants: {
      width: 116,
      align: "end",
      placeholders: ["0", "100"],
    },
  }
  return AGENT_COLUMNS.map((column) => ({
    ...column,
    ...looks[column.key],
    editable: mayEdit(column.key, rights),
    blockedWhy: isEditKey(column.key) ? (row: AgentRow) => blockedWhy(column.key, row) : undefined,
  }))
}

export type InviteBatchSetup = { batchLimit: number; budget: string | null; blocked: string | null }

/**
 * The Marketing Agents list on the standard table (#818), laid out as
 * Interviews is: every agent, searched, filtered, sorted and paged here as
 * staff type. Retired agents are out until the Status filter takes them in.
 * The state is the address, written with replaceState; a row opens the
 * agent's side sheet.
 *
 * The pencil after Filter turns on edit mode (#822), the same as Interviews'
 * (../_table/use-table-edits.tsx): Agent, Mobile and Code change in place for
 * staff who edit agents, Discount for staff who set discounts. The rules are
 * the page's own (cells.ts).
 */
export function AgentsBoard({
  rows,
  total,
  today,
  savedRows,
  savedView,
  permissions,
  canDelete,
  standard,
  accessOff,
  emailUnknown,
  claimsUnknown,
  filterNames,
  invites,
}: {
  rows: SeenRows<AgentRow>
  // How many agents aren't retired, beside the title.
  total: number
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
  permissions: readonly Permission[]
  canDelete: boolean
  // Null when it couldn't be read.
  standard: { amount: number; agentsOnStandard: number } | null
  accessOff: boolean
  // The agents' emails and accounts couldn't be read.
  emailUnknown: boolean
  // The waiting email claims couldn't be read.
  claimsUnknown: boolean
  // What "Filtered by" calls the import the list shows.
  filterNames: FilterNames
  invites: InviteBatchSetup
}) {
  const router = useRouter()
  const canApprove = permissions.includes("agents.approve")
  const canManageDiscounts = permissions.includes("discount_codes.manage")
  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const at = useTableState(AGENTS_TABLE, { savedRows, href: (next) => agentsListHref(next, null) })
  const { state, terms, set } = at
  const more = useRef<HTMLButtonElement>(null)
  const [sendingInvites, setSendingInvites] = useState(false)
  const [changingStandard, setChangingStandard] = useState(false)

  const columns = useMemo(() => tableColumns(terms, today, { details: canApprove, discount: canManageDiscounts }), [terms, today, canApprove, canManageDiscounts])
  const edits = useTableEdits({
    storageKey: "drafts:agents",
    rows,
    columns,
    rules: EDIT_RULES,
    onStart: () => {
      if (state.open) set({ open: null })
    },
  })
  const list = useTableList({ at, columns, rows, savedView, keep: edits.keep, filterNames })
  const { on } = list

  // With changes waiting, another page asks Save, Discard or Keep editing first.
  const goTo = (to: string) => {
    if (!askBeforeLeaving(to)) router.push(to)
  }
  const items: MoreItem[] = [
    ...(canApprove
      ? [
          { icon: "upload" as const, label: "Import", onClick: () => goTo("/staff/agents/import") },
          { icon: "mail" as const, label: "Send invites", onClick: () => setSendingInvites(true) },
        ]
      : []),
    "export",
    "print",
    ...(standard && canManageDiscounts ? [{ icon: "discounts" as const, label: "Change the standard discount", onClick: () => setChangingStandard(true) }] : []),
  ]
  const open = state.open ? (rows.find((row) => row.id === state.open) ?? null) : null
  const search = state.q.trim()
  const importBatch = state.own.import ?? null

  return (
    <>
      <PageHeader
        title="Marketing Agents"
        count={total}
        countLabel={`${total} ${total === 1 ? "agent" : "agents"}`}
        more={
          <TableMore
            table={AGENTS_TABLE}
            rows={rows}
            state={state}
            shown={list.drawn.map((column) => column.key)}
            items={items}
            exportPath="/staff/agents/export"
            printAction={printAgents}
            permissions={permissions}
            buttonRef={more}
          />
        }
        actions={canApprove && <CreateAgent />}
      />
      <TableStage>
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
        <ToolsRow table>
          <SearchField value={state.q} onChange={(q) => set({ q })} label="Search agents by name, code or mobile" placeholder="Search a name, code or mobile" />
          <ChangeView {...list.changeView} />
          <FilterGroupsMenu title="Filter agents by" {...list.filterMenu} />
          {edits.canEdit && <EditTableButton {...edits.pencil} />}
        </ToolsRow>

        {edits.panel}

        {on.length > 0 && <FilterLine filters={on} onClear={list.clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {list.matchWords}
        </p>

        <StandardTable
          {...list.tableProps}
          label="Marketing Agents"
          rowKey={rowKey}
          today={today}
          {...edits.tableProps}
          onOpen={(row) => set({ open: row.id })}
          rowLabel={rowLabel}
          openKey={state.open}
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
              clear={rows.length > 0 ? list.clearLinks : undefined}
            />
          }
        />
      </TableStage>

      <AgentSheet
        agent={open}
        open={open !== null}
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
      {canApprove && (
        <SendInvites
          importBatchId={importBatch}
          // As the batch picks them, within the import the list shows now.
          waiting={rows.filter((row) => row.batchable && (!importBatch || row.importBatchId === importBatch)).length}
          {...invites}
          open={sendingInvites}
          onOpenChange={setSendingInvites}
          finalFocus={more}
        />
      )}
      {standard && canManageDiscounts && (
        <StandardDiscountChange
          amount={standard.amount}
          agentsOnStandard={standard.agentsOnStandard}
          open={changingStandard}
          onOpenChange={setChangingStandard}
          finalFocus={more}
        />
      )}
    </>
  )
}
