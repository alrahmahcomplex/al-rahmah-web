"use client"

import { useRouter } from "next/navigation"
import { useMemo, useRef, useState } from "react"

import {
  ChangeView,
  CodeText,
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
import { spacedPhone, tzs } from "@/lib/format"
import { nameMarks } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { formatDate } from "@/lib/school-calendar"
import type { CellValue } from "@/lib/table-board"
import type { FilterNames, SeenRows } from "@/lib/table-page"

import { TableMore, type MoreItem } from "../_table/table-more"
import { useTableList, useTableState } from "../_table/use-table-page"
import { AgentSheet } from "./agent-sheet"
import { ACCOUNT_TAG, AGENT_COLUMNS, AGENTS_TABLE, agentsListHref, codeMarks, phoneMarks, STATUS_TONE, type AgentRow, type ColumnKey } from "./board"
import { CreateAgent } from "./create-agent"
import { printAgents } from "./file-actions"
import { SendInvites } from "./invite-batch"
import { StandardDiscountChange } from "./standard-discount-sheet"
import "./agents.css"

// What a sort button says the next press does.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const DATE_SORT_WORDS = { lowest: "oldest first", highest: "newest first", usual: "back to the newest first" }
const NUMBER_SORT_WORDS = { lowest: "lowest first", highest: "highest first", usual: "back to the newest first" }

const quiet = (words: string) => <span className="kit-st-none">{words}</span>
const amount = (value: CellValue) => tzs(Number(value))
const rowKey = (row: AgentRow) => row.id
const rowLabel = (row: AgentRow) => `${row.fullName}, ${row.code}: open the agent`

// Each column's look, beside its rules in board.ts. The widths are the first paint's, before the values are measured.
type Look = Omit<StandardColumn<AgentRow>, keyof (typeof AGENT_COLUMNS)[number]>

/** The Marketing Agents columns as the table draws them. */
function tableColumns(terms: readonly string[], today: string): (StandardColumn<AgentRow> & { key: ColumnKey })[] {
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
      cell: (row) => <NameCell name={<Highlight text={row.fullName} marks={nameMarks(row.fullName, terms)} />} closed={row.retired} />,
    },
    mobile: {
      width: 156,
      sortWords: NUMBER_SORT_WORDS,
      cell: (row) => {
        if (!row.phone) return quiet("No mobile")
        const shown = spacedPhone(row.phone)
        return (
          <span className="kit-nowrap">
            <Highlight text={shown} marks={phoneMarks(row, shown, terms)} />
          </span>
        )
      },
    },
    code: {
      width: 100,
      sortWords: NAME_SORT_WORDS,
      cell: (row) => (
        <CodeText className="kit-nowrap">
          <Highlight text={row.code} marks={codeMarks(row, terms)} />
        </CodeText>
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
      words: (_, value) => amount(value),
      cell: (_, value) => amount(value),
    },
    applicants: {
      width: 116,
      align: "end",
      placeholders: ["0", "100"],
    },
  }
  return AGENT_COLUMNS.map((column) => ({ ...column, ...looks[column.key] }))
}

export type InviteBatchSetup = { batchLimit: number; budget: string | null; blocked: string | null }

/**
 * The Marketing Agents list on the standard table (#818), laid out as
 * Interviews is: every agent, searched, filtered, sorted and paged here as
 * staff type. Retired agents are out until the Status filter takes them in.
 * The state is the address, written with replaceState; a row opens the
 * agent's side sheet.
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

  const columns = useMemo(() => tableColumns(terms, today), [terms, today])
  const list = useTableList({ at, columns, rows, savedView, filterNames })
  const { on } = list

  const items: MoreItem[] = [
    ...(canApprove
      ? [
          { icon: "upload" as const, label: "Import", onClick: () => router.push("/staff/agents/import") },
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
        </ToolsRow>

        {on.length > 0 && <FilterLine filters={on} onClear={list.clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {list.matchWords}
        </p>

        <StandardTable
          {...list.tableProps}
          label="Marketing Agents"
          rowKey={rowKey}
          today={today}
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
