"use client"

import { useMemo, useOptimistic, useState, useTransition } from "react"

import {
  Button,
  ChangeView,
  CodeText,
  EditTableButton,
  EmptyState,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  NameCell,
  PageHeader,
  SearchField,
  StandardTable,
  TableStage,
  toast,
  ToolsRow,
  useFreshOpen,
  type RowsPerPage,
  type StandardColumn,
} from "@/components/kit"
import { counted, formatCount, tzs } from "@/lib/format"
import { nameMarks } from "@/lib/list-board"
import { orLost, SAVE_LOST } from "@/lib/save"
import { formatDate } from "@/lib/school-calendar"
import type { PromoState } from "@/lib/services/promo-codes"
import type { CellValue } from "@/lib/table-board"
import type { SeenRows } from "@/lib/table-page"

import type { TableEditRules } from "../_table/table-edits"
import { TableMore, type MoreItem } from "../_table/table-more"
import { useTableEdits } from "../_table/use-table-edits"
import { useTableList, useTableState } from "../_table/use-table-page"
import { parseDiscount } from "../agents/cells"
import { DiscountChip } from "../agents/discount-fields"
import { DISCOUNT_REASON_MAX } from "../agents/discount-outcome"
import { changePromoState } from "./actions"
import { codeMatches, PROMO_COLUMNS, PROMO_TABLE, promoCodesHref, type PromoColumnKey, type PromoRow } from "./board"
import { blockedWhy, changeNote, changesOf, checkCell, isEditKey, parseName, parseNote, tableAnswers } from "./cells"
import { readPromoSaveCheck, savePromoTable } from "./edit-actions"
import { printPromoCodes } from "./file-actions"
import { CODE_FIXED, effectiveState, promoStateChip, type PromoOutcome } from "./messages"
import { PromoSheet } from "./promo-sheet"

const MORE: readonly MoreItem[] = ["export", "print"]

const AZ = { lowest: "A to Z", highest: "Z to A", usual: "back to the usual order" }
const rowKey = (row: PromoRow) => row.id
const rowLabel = (row: PromoRow) => `Open ${row.code}`
// An amount being typed may not be one yet: it shows as typed, in red.
const shillings = (_: PromoRow, value: CellValue) => (typeof value === "number" ? tzs(value) : (value ?? "–"))
const money = (row: PromoRow, value: CellValue) => <span className="kit-nowrap">{shillings(row, value)}</span>

// What the shared edit mode (_table/use-table-edits.tsx) asks of this page.
const editRules = (today: string): TableEditRules<PromoRow> => ({
  check: (row, key, get) => checkCell(row, key, get, today),
  reason: { min: 1, max: DISCOUNT_REASON_MAX },
  named: (row) => ({ name: row.code, note: row.name }),
  beforeCheck: async (rows) => {
    const asks = rows.flatMap(({ row, changes: { discount, last_day: lastDay } }) =>
      discount || lastDay ? [{ promoId: row.id, amount: discount && Number(discount.to), endsOn: lastDay && (lastDay.to as string | null) }] : [],
    )
    const fees = new Map(asks.length ? await orLost(() => readPromoSaveCheck(asks), []) : [])
    return ({ row, changes }, key) => changeNote(row, key, changes, fees)
  },
  save: async (rows, reason) => {
    const saved = await savePromoTable(
      rows.map(({ row, changes }) => ({ promoId: row.id, changes: changesOf(changes) })),
      reason,
    )
    return saved.ok ? { ok: true, rows: tableAnswers(saved.rows) } : saved
  },
})

/** Pause, Resume or End on its way to the database: the code and its new state. */
type Changing = { id: string; state: PromoState }
type Look = Omit<StandardColumn<PromoRow>, keyof (typeof PROMO_COLUMNS)[number]>

/** The Promo codes columns as the table draws them, beside their rules in board.ts. The widths are the first paint's. */
export function tableColumns({ terms, changing, today, canManage }: { terms: readonly string[]; changing: Changing | null; today: string; canManage: boolean }): (StandardColumn<PromoRow> & { key: PromoColumnKey })[] {
  const looks: Record<PromoColumnKey, Look> = {
    code: {
      width: 140,
      frozen: true,
      sortWords: AZ,
      lockWhy: CODE_FIXED,
      cell: (row) => (
        <CodeText className="kit-nowrap">
          <Highlight text={row.code} marks={codeMatches(row.code, terms) ? [[0, row.code.length]] : []} />
        </CodeText>
      ),
    },
    name: {
      width: 220,
      sortWords: AZ,
      parse: parseName,
      cell: (_, value) => (value ? <NameCell name={<Highlight text={String(value)} marks={nameMarks(String(value), terms)} />} /> : <span className="kit-st-none">–</span>),
    },
    note: { width: 240, sortWords: AZ, parse: parseNote },
    discount: { width: 156, align: "end", money: true, placeholders: ["0", "50000"], parse: parseDiscount, words: shillings, cell: money },
    fee: { width: 156, align: "end", money: true, placeholders: ["0", "50000"], words: shillings, cell: money },
    last_day: {
      width: 124,
      editBounds: () => ({ min: today }),
      words: (_, value) => (value ? formatDate(String(value)) : "No end date"),
      cell: (_, value) => (value ? <span className="kit-nowrap">{formatDate(String(value))}</span> : <span className="kit-st-none">No end date</span>),
    },
    status: {
      width: 112,
      cell: (row) => {
        const chip = promoStateChip(changing?.id === row.id ? effectiveState(changing.state, row.endsOn, today) : row.effectiveState)
        return <DiscountChip tone={chip.tone}>{chip.label}</DiscountChip>
      },
    },
    students: { width: 96, align: "end", words: (_, value) => formatCount(Number(value)), cell: (row) => formatCount(row.studentCount) },
  }
  return PROMO_COLUMNS.map((column) => ({
    ...column,
    ...looks[column.key],
    editable: canManage && isEditKey(column.key),
    blockedWhy: isEditKey(column.key) ? blockedWhy : undefined,
  }))
}

/**
 * The Promo codes list on the standard table (#817, laid out like Interviews):
 * searched, filtered, sorted and paged here as staff type, its state in the
 * address. A row opens the code's sheet, where Pause, Resume and End stay:
 * they show in the row's Status and in the sheet at once, and go back if the
 * database refuses them, with the reason in the sheet. The search, the
 * filters and the files go by what is saved.
 *
 * The pencil after Filter turns on edit mode (#823), the same as Interviews'
 * (../_table/use-table-edits.tsx): Name, Note, Interview discount and Last
 * day change in place for staff who set discounts. The rules are the page's
 * own (cells.ts).
 */
export function PromoCodes({
  rows,
  highestAgentAmount,
  canManage,
  today,
  origin,
  savedRows,
  savedView,
  canDelete = false,
}: {
  rows: SeenRows<PromoRow>
  // The most an agent's code gives now, or null when it couldn't be read.
  highestAgentAmount: number | null
  canManage: boolean
  today: string
  // The request's origin, for the link parents open; null when it can't be read.
  origin: string | null
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
  // The view cookie's value the server read, so the first paint shows the same columns.
  savedView: string | undefined
  // Delete records with discount_codes.manage (#648).
  canDelete?: boolean
}) {
  // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
  const at = useTableState(PROMO_TABLE, { savedRows, href: (next) => promoCodesHref(next, null) })
  const { state, terms, set } = at
  const [changing, setChanging] = useOptimistic<Changing | null>(null)
  const columns = useMemo(() => tableColumns({ terms, changing, today, canManage }), [terms, changing, today, canManage])
  const rules = useMemo(() => editRules(today), [today])
  const edits = useTableEdits({
    storageKey: "drafts:promo-codes",
    rows,
    columns,
    rules,
    onStart: () => {
      if (state.open) set({ open: null })
    },
  })
  const list = useTableList({ at, columns, rows, savedView, keep: edits.keep })

  // Which sheet is open: a code's id, or "new". Each opening starts afresh:
  // `fresh.opening` is the sheet's key.
  const [sheet, setSheet] = useState<{ id: string | "new"; open: boolean }>({ id: "new", open: false })
  const fresh = useFreshOpen(today)
  const [stateRefusal, setStateRefusal] = useState<string | null>(null)
  const [statePending, startStateChange] = useTransition()
  const saved = sheet.id === "new" ? null : (rows.find((code) => code.id === sheet.id) ?? null)
  const promo = saved && changing?.id === saved.id ? { ...saved, state: changing.state, effectiveState: effectiveState(changing.state, saved.endsOn, today) } : saved

  // ?open=<id> opens that code's sheet, as the top bar search does, and
  // opening a code puts it there, as the other lists do, so a reload or a
  // shared address opens the same sheet. Closing the sheet takes it out of
  // the address, so the same code can open again.
  const asked = state.open
  const [openedFor, setOpenedFor] = useState<string | null>(null)
  if (asked !== openedFor) {
    setOpenedFor(asked)
    if (asked && rows.some((code) => code.id === asked)) {
      setStateRefusal(null)
      fresh.start()
      setSheet({ id: asked, open: true })
    } else if (!asked && openedFor && sheet.id === openedFor) {
      // Back from the address that opened it closes the sheet.
      setSheet((current) => ({ ...current, open: false }))
    }
  }

  function openSheet(id: string | "new") {
    setStateRefusal(null)
    // A code opens through its address, as the other lists do: the check
    // above opens the sheet once the address arrives.
    if (id !== "new" && id !== asked) return set({ open: id })
    fresh.start()
    setSheet({ id, open: true })
  }

  function closeSheet() {
    setSheet((current) => ({ ...current, open: false }))
    // The address is read afresh: `asked` can lag a change of address still on its way.
    if (new URLSearchParams(window.location.search).has("open")) set({ open: null })
  }

  function changeOpen(open: boolean) {
    if (statePending) return
    if (open) setSheet((current) => ({ ...current, open }))
    else closeSheet()
  }

  function changeState(id: string, code: string, to: PromoState, reason: string) {
    setStateRefusal(null)
    startStateChange(async () => {
      setChanging({ id, state: to })
      const outcome: PromoOutcome = await orLost(() => changePromoState(id, to, reason, code), { status: "refused", message: SAVE_LOST })
      if (outcome.status === "refused") return setStateRefusal(outcome.message)
      closeSheet()
      toast(outcome.message)
    })
  }

  const newButton = canManage && <Button onClick={() => openSheet("new")}>New Promo code</Button>
  const search = state.q.trim()

  return (
    <>
      <PageHeader
        title="Promo codes"
        count={rows.length}
        countLabel={counted(rows.length, ...PROMO_TABLE.nouns)}
        more={
          <TableMore
            table={PROMO_TABLE}
            rows={rows}
            state={state}
            shown={list.drawn.map((column) => column.key)}
            items={MORE}
            exportPath="/staff/promo-codes/export"
            printAction={printPromoCodes}
          />
        }
        // With no codes yet, the empty list holds the one action.
        actions={rows.length > 0 && newButton}
      />
      <TableStage>
        <ToolsRow table>
          <SearchField value={state.q} onChange={(q) => set({ q })} label="Search the Promo codes by code or name" placeholder="Search a code or name" />
          <ChangeView {...list.changeView} />
          <FilterGroupsMenu title="Filter promo codes by" {...list.filterMenu} />
          {edits.canEdit && <EditTableButton {...edits.pencil} />}
        </ToolsRow>

        {edits.panel}

        {list.on.length > 0 && <FilterLine filters={list.on} onClear={list.clearFilters} />}
        <p className="sr-only" aria-live="polite">
          {list.matchWords}
        </p>

        <StandardTable
          {...list.tableProps}
          label="Promo codes"
          rowKey={rowKey}
          today={today}
          {...edits.tableProps}
          // The whole row opens the code's sheet (#343: named "Open …", so a screen reader says what it does).
          onOpen={(row) => openSheet(row.id)}
          rowLabel={rowLabel}
          openKey={asked}
          empty={
            rows.length === 0 ? (
              <EmptyState title="No Promo codes yet" action={newButton || undefined} />
            ) : (
              <EmptyState
                title={search ? `No Promo code matches “${search}”${list.on.length ? " with these filters" : ""}.` : "No Promo codes match these filters."}
                clear={list.clearLinks}
              />
            )
          }
        />
      </TableStage>

      <PromoSheet
        key={fresh.opening}
        open={sheet.open}
        onOpenChange={changeOpen}
        promo={promo}
        origin={origin}
        highestAgentAmount={highestAgentAmount}
        canManage={canManage}
        statePending={statePending}
        stateRefusal={stateRefusal}
        onChangeState={(to, reason) => promo && changeState(promo.id, promo.code, to, reason)}
        onSaved={closeSheet}
        canDelete={canDelete}
      />
    </>
  )
}
