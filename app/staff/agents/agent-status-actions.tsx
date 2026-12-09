"use client"

import { useEffect, useId, useRef, useState, useTransition } from "react"

import { Button, FieldHint, Note, Sheet, StatusLine, TextArea, toast } from "@/components/kit"
import type { AgentStatusAction, FeeImpact as FeeImpactList } from "@/lib/services/marketing-agents"

import { changeMarketingAgentStatus, readAgentFeeImpact } from "./actions"
import { FeeImpact } from "./fee-impact"
import "./agents.css"
import { actionEffect, actionVerb, STATUS_LOST, STATUS_REASON_MAX } from "./outcome"

type Agent = { id: string; fullName: string; code: string }

// Switch off or Switch on, and Retire, from an agent's More menu, for staff
// with agents.approve. Each opens a sheet that first lists the families whose
// interview fee the change moves and asks for a reason.
type Impact = { status: "loading" } | { status: "ready"; impact: FeeImpactList } | { status: "refused"; message: string }

export function AgentStatusSheet({
  agent,
  action,
  open,
  onOpenChange,
}: {
  agent: Agent
  action: AgentStatusAction
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [impact, setImpact] = useState<Impact>({ status: "loading" })
  const [reason, setReason] = useState("")
  const [missing, setMissing] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const reasonId = useId()
  const hintId = useId()
  const errorId = useId()
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  const verb = actionVerb(action)

  // The reason can have focus while the families are still loading (Tab
  // reaches it). When the list arrives above it, the focused field is pushed
  // below the scrolling body's edge, so bring it back into view.
  useEffect(() => {
    const field = reasonRef.current
    if (impact.status !== "loading" && field && field === document.activeElement) {
      field.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
  }, [impact.status])

  // Each opening starts afresh, and reads the families again, so the list is the one the change will meet.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setMissing(false)
      setRefusal(null)
      setImpact({ status: "loading" })
    }
  }
  useEffect(() => {
    if (!open) return
    let current = true
    readAgentFeeImpact(agent.id, action)
      .then((answer) => current && setImpact(answer))
      .catch(
        () =>
          current &&
          setImpact({
            status: "refused",
            message: "The families could not be listed just now. Try again in a moment.",
          }),
      )
    return () => {
      current = false
    }
  }, [open, agent.id, action])

  function changeOpen(next: boolean) {
    if (pending) return
    onOpenChange(next)
  }

  function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (reason.trim() === "") return setMissing(true)
    setRefusal(null)
    startTransition(async () => {
      let outcome
      try {
        outcome = await changeMarketingAgentStatus(agent.id, action, reason, {
          fullName: agent.fullName,
          code: agent.code,
        })
      } catch {
        outcome = { status: "refused" as const, message: STATUS_LOST }
      }
      if (outcome.status === "refused") return setRefusal(outcome.message)
      onOpenChange(false)
      setReason("")
      toast(outcome.message)
    })
  }

  return (
    <Sheet
      open={open}
      onOpenChange={changeOpen}
      title={`${verb} ${agent.fullName}?`}
      hint={actionEffect(action, agent.code)}
      closeLabel="Close"
      foot={
        <>
          <Button
            type="submit"
            form={`${reasonId}-form`}
            variant={action === "switch-on" ? "go" : "bad"}
            size="wide"
            disabled={pending || impact.status !== "ready" || reason.trim() === ""}
          >
            {pending ? "Saving…" : `${verb} ${agent.code}`}
          </Button>
          <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={pending}>
            Cancel
          </Button>
        </>
      }
    >
      <form id={`${reasonId}-form`} className="ag-stack" onSubmit={confirm} noValidate>
        <FeeImpact impact={impact.status === "ready" ? { status: "ready", families: impact.impact.families } : impact} />

        <div className="ag-field">
          <TextArea
            ref={reasonRef}
            id={reasonId}
            placeholder="Reason"
            aria-label="Reason"
            value={reason}
            maxLength={STATUS_REASON_MAX}
            // Tab can land on the field while it sits below the scrolling body's edge.
            onFocus={(event) =>
              event.currentTarget.scrollIntoView({
                block: "nearest",
                inline: "nearest",
              })
            }
            onChange={(event) => {
              setReason(event.target.value)
              setMissing(false)
            }}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? `${hintId} ${errorId}` : hintId}
          />
          <FieldHint id={hintId}>
            Required. Kept with the agent&apos;s history.
          </FieldHint>
        </div>
        {missing && (
          <StatusLine id={errorId}>
            Write why you are making this change.
          </StatusLine>
        )}
        {refusal && (
          <Note tone="bad" role="alert">
            {refusal}
          </Note>
        )}
      </form>
    </Sheet>
  )
}
