"use client"

import { useSearchParams } from "next/navigation"
import { useOptimistic, useState, useTransition } from "react"

import { Button, Card, CodeText, EmptyState, PageHeader, PageStack, Table, toast, useFreshOpen } from "@/components/kit"
import { orLost, SAVE_LOST } from "@/lib/save"
import type { PromoCode, PromoState } from "@/lib/services/promo-codes"

import { DiscountChip } from "../agents/discount-fields"
import { changePromoState } from "./actions"
import { effectiveState, promoAmountLine, promoStateChip, type PromoOutcome } from "./messages"
import { PromoSheet } from "./promo-sheet"
import "../agents/agents.css"

// The Promo codes page below its heading line: New Promo code, the list,
// and the sheet a row opens. Pause, Resume and End show on the row and in
// the sheet at once, and go back if the database refuses them, with the
// reason in the sheet.
export function PromoCodes({
  codes,
  highestAgentAmount,
  canManage,
  today,
  origin,
  canDelete = false,
}: {
  codes: PromoCode[]
  // The most an agent's code gives now, or null when it couldn't be read.
  highestAgentAmount: number | null
  canManage: boolean
  today: string
  // The request's origin, for the link parents open; null when it can't be read.
  origin: string | null
  // Delete records with discount_codes.manage (#648).
  canDelete?: boolean
}) {
  const [shown, setState] = useOptimistic(codes, (list, change: { id: string; state: PromoState }) =>
    list.map((promo) =>
      promo.id === change.id ? { ...promo, state: change.state, effectiveState: effectiveState(change.state, promo.endsOn, today) } : promo,
    ),
  )
  // Which sheet is open: a code's id, or "new". Each opening starts afresh:
  // `fresh.opening` is the sheet's key.
  const [sheet, setSheet] = useState<{ id: string | "new"; open: boolean }>({ id: "new", open: false })
  const fresh = useFreshOpen(today)
  const [stateRefusal, setStateRefusal] = useState<string | null>(null)
  const [statePending, startStateChange] = useTransition()
  const promo = sheet.id === "new" ? null : (shown.find((code) => code.id === sheet.id) ?? null)

  // ?open=<id> opens that code's sheet, as the top bar search does, and
  // opening a code puts it there, as the other lists do, so a reload or a
  // shared address opens the same sheet. Closing the sheet takes it out of
  // the address, so the same code can open again.
  const asked = useSearchParams().get("open")
  const [openedFor, setOpenedFor] = useState<string | null>(null)
  if (asked !== openedFor) {
    setOpenedFor(asked)
    if (asked && shown.some((code) => code.id === asked)) {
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
    if (id !== "new" && id !== asked) return window.history.replaceState(null, "", `/staff/promo-codes?open=${encodeURIComponent(id)}`)
    fresh.start()
    setSheet({ id, open: true })
  }

  function closeSheet() {
    setSheet((current) => ({ ...current, open: false }))
    // The address is read afresh: `asked` can lag a change of address still on its way.
    if (new URLSearchParams(window.location.search).has("open")) window.history.replaceState(null, "", "/staff/promo-codes")
  }

  function changeOpen(open: boolean) {
    if (statePending) return
    if (open) setSheet((current) => ({ ...current, open }))
    else closeSheet()
  }

  function changeState(id: string, code: string, to: PromoState, reason: string) {
    setStateRefusal(null)
    startStateChange(async () => {
      setState({ id, state: to })
      const outcome: PromoOutcome = await orLost(() => changePromoState(id, to, reason, code), { status: "refused", message: SAVE_LOST })
      if (outcome.status === "refused") return setStateRefusal(outcome.message)
      closeSheet()
      toast(outcome.message)
    })
  }

  const newButton = canManage && <Button onClick={() => openSheet("new")}>New Promo code</Button>

  return (
    <PageStack>
      <PageHeader
        title="Promo codes"
        subtitle="Codes for campaigns and groups. No agent, no commission, no login."
        // With no codes yet, the empty list holds the one action.
        actions={shown.length > 0 && newButton}
      />

      {shown.length === 0 ? (
        <Card role="status">
          <EmptyState title="No Promo codes yet" action={newButton || undefined} />
        </Card>
      ) : (
        <Card>
          <Table
            label="Promo codes"
            rows={shown}
            rowKey={(code) => code.id}
            // The whole row opens the code's sheet (#343: named "Open …", so a screen reader says what it does).
            onOpen={(code) => openSheet(code.id)}
            rowLabel={(code) => `Open ${code.code}`}
            columns={[
              { header: "Code", rowHeader: true, cell: (code) => <CodeText className="ag-nowrap">{code.code}</CodeText> },
              {
                header: "Name",
                cell: (code) => (
                  <span className="ag-cell">
                    <span className="ag-strong">{code.name}</span>
                    {code.note && <small>{code.note}</small>}
                  </span>
                ),
              },
              {
                header: "Interview discount",
                cell: (code) => {
                  const amount = promoAmountLine(code.amount)
                  return (
                    <span className="ag-nowrap">
                      <span className="ag-strong ag-num">{amount.off}</span> <span className="ag-quiet">{amount.fee}</span>
                    </span>
                  )
                },
              },
              {
                header: "Status",
                cell: (code) => {
                  const chip = promoStateChip(code.effectiveState)
                  return <DiscountChip tone={chip.tone}>{chip.label}</DiscountChip>
                },
              },
              { header: "Students", align: "end", cell: (code) => code.studentCount },
            ]}
          />
        </Card>
      )}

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
    </PageStack>
  )
}
