"use client"

import { useId, useState, useTransition, type RefObject } from "react"
import { Button, FieldStack, Note, Sheet, toast } from "@/components/kit"
import { orLost } from "@/lib/save"

import { readStandardDiscountImpact, saveStandardDiscount } from "./discount-actions"
import { DiscountImpact, MoneyField, ReasonField, useImpact } from "./discount-fields"
import { AMOUNT_HINT, DISCOUNT_LOST, parseAmount, REASON_MISSING, standardHelp, type DiscountOutcome } from "./discount-outcome"
import "./agents.css"

// Change the standard discount, from the page's More menu (#818), for roles that set discount amounts: what
// every agent's code gives unless the agent has an own amount.
export function StandardDiscountChange({
  amount,
  agentsOnStandard,
  open,
  onOpenChange,
  finalFocus,
}: {
  amount: number
  agentsOnStandard: number
  open: boolean
  onOpenChange: (open: boolean) => void
  // The More button, which takes the keyboard back when the sheet closes.
  finalFocus?: RefObject<HTMLElement | null>
}) {
  const [opening, setOpening] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setOpening((count) => count + 1)
      setRefusal(null)
    }
  }

  function changeOpen(next: boolean) {
    if (pending) return
    onOpenChange(next)
  }

  function save(next: number, reason: string) {
    setRefusal(null)
    startTransition(async () => {
      const outcome: DiscountOutcome = await orLost(() => saveStandardDiscount(next, reason), { status: "refused", message: DISCOUNT_LOST })
      if (outcome.status === "refused") return setRefusal(outcome.message)
      onOpenChange(false)
      toast(outcome.message)
    })
  }

  return (
    <StandardSheet
      key={opening}
      open={open}
      onOpenChange={changeOpen}
      amount={amount}
      agentsOnStandard={agentsOnStandard}
      pending={pending}
      refusal={refusal}
      onSave={save}
      finalFocus={finalFocus}
    />
  )
}

function StandardSheet({
  open,
  onOpenChange,
  amount,
  agentsOnStandard,
  pending,
  refusal,
  onSave,
  finalFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  amount: number
  agentsOnStandard: number
  pending: boolean
  refusal: string | null
  onSave: (amount: number, reason: string) => void
  finalFocus?: RefObject<HTMLElement | null>
}) {
  const ids = useId()
  const [typed, setTyped] = useState(String(amount))
  const [reason, setReason] = useState("")
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({})
  const typedAmount = parseAmount(typed)
  const changed = typedAmount !== amount
  const impact = useImpact(changed && typedAmount !== null ? String(typedAmount) : null, () => readStandardDiscountImpact(typedAmount ?? amount))

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !changed) return
    const found = {
      amount: typedAmount === null ? AMOUNT_HINT : undefined,
      reason: reason.trim() === "" ? REASON_MISSING : undefined,
    }
    setErrors(found)
    if (found.amount || found.reason || typedAmount === null) return
    onSave(typedAmount, reason)
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      placement="side"
      title="Standard discount"
      hint="What every agent's code gives unless the agent has an own amount."
      closeLabel="Close"
      finalFocus={finalFocus}
      foot={
        <>
          <Button type="submit" form={`${ids}-form`} size="wide" pending={pending} disabled={!changed}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button variant="ghost" size="wide" aria-disabled={pending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </>
      }
    >
      <FieldStack as="form" id={`${ids}-form`} onSubmit={submit} noValidate>
        <MoneyField
          id={`${ids}-amount`}
          label="Amount off the TZS 50,000 interview fee"
          value={typed}
          onChange={(value) => {
            setTyped(value)
            setErrors((current) => ({ ...current, amount: undefined }))
          }}
          help={typedAmount !== null ? standardHelp(typedAmount, agentsOnStandard) : null}
          error={errors.amount}
        />
        {changed && (
          <FieldStack>
            <ReasonField
              id={`${ids}-reason`}
              value={reason}
              onChange={(value) => {
                setReason(value)
                setErrors((current) => ({ ...current, reason: undefined }))
              }}
              error={errors.reason}
            />
            <DiscountImpact impact={impact} />
          </FieldStack>
        )}
        {refusal && (
          <Note tone="bad" role="alert">
            {refusal}
          </Note>
        )}
      </FieldStack>
    </Sheet>
  )
}
