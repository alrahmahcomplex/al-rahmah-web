"use client"

import { useId, useState, useTransition } from "react"

import { Button, ButtonRow, ChoiceTiles, FieldGroup, FieldHint, FieldLegend, FieldStack, Note, Sheet, StatusLine } from "@/components/kit"
import { orLost } from "@/lib/save"
import { REOPENING_REASON_MAX } from "@/lib/services/reopening-requests"

import { TextArea } from "./form-controls"
import { approveReopeningAction, rejectReopeningAction } from "./reopening-decision-actions"
import { RETAKE_LABELS, type DecisionOutcome } from "./reopening-decision-outcome"

const LOST_REQUEST: DecisionOutcome = {
  status: "refused",
  message: "The decision could not be confirmed. Check your connection, reload the page and see whether it was saved.",
}

type DecideReopeningProps = {
  leadId: string
  requestId: string
  studentName: string
  admissionNumber: string
  // What approving does to the lead, in words.
  consequence: string
  // The lead was declined from Interviewed or Enrolled: the approver chooses
  // between a retaken interview and enrolling without one.
  askRetake: boolean
}

// Approve and Reject, for approvers, on a Pending request. Each asks in a
// sheet first. A decision that lands refreshes the page: an approved lead
// opens again, and a rejected request moves to the earlier requests with its
// reason.
export function DecideReopening(props: DecideReopeningProps) {
  return (
    <ButtonRow>
      <ApproveReopening {...props} />
      <RejectReopening {...props} />
    </ButtonRow>
  )
}

function useDecision() {
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function send(decide: () => Promise<DecisionOutcome>, done: () => void) {
    setRefusal(null)
    startTransition(async () => {
      const outcome: DecisionOutcome = await orLost(() => decide(), LOST_REQUEST)
      if (outcome.status === "refused") setRefusal(outcome.message)
      else done()
    })
  }

  return { refusal, setRefusal, pending, send }
}

function ApproveReopening({ leadId, requestId, studentName, admissionNumber, consequence, askRetake }: DecideReopeningProps) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState<"retake" | "enrol" | null>(null)
  const [missing, setMissing] = useState(false)
  const { refusal, setRefusal, pending, send } = useDecision()
  const errorId = useId()
  const formId = useId()

  function changeOpen(next: boolean) {
    setOpen(next)
    if (!next) {
      setChoice(null)
      setMissing(false)
      setRefusal(null)
    }
  }

  function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (askRetake && choice === null) return setMissing(true)
    const enrolWithoutRetake = askRetake ? choice === "enrol" : null
    send(() => approveReopeningAction(leadId, requestId, enrolWithoutRetake), () => setOpen(false))
  }

  return (
    <>
      <Button variant="ghost" size="small" onClick={() => changeOpen(true)}>
        Approve
      </Button>
      <Sheet
        open={open}
        onOpenChange={changeOpen}
        busy={pending}
        title={`Approve reopening ${studentName}?`}
        hint={
          <>
            {admissionNumber}. {consequence}
          </>
        }
        closeLabel="Close"
        foot={
          <>
            <Button type="submit" form={formId} size="wide" pending={pending}>
              {pending ? "Approving…" : "Approve and reopen"}
            </Button>
            <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={pending || undefined}>
              Cancel
            </Button>
          </>
        }
      >
        <FieldStack as="form" narrow id={formId} onSubmit={approve} noValidate>
          {askRetake && (
            <ChoiceTiles
              name="retake"
              legend={<FieldLegend>The application was declined after its interview. How does it go on?</FieldLegend>}
              layout="rows"
              options={(["retake", "enrol"] as const).map((value) => ({ value, label: RETAKE_LABELS[value] }))}
              value={choice}
              onChange={(value) => {
                setChoice(value as "retake" | "enrol")
                setMissing(false)
              }}
              describedBy={missing ? errorId : undefined}
            />
          )}
          {missing && (
            <StatusLine id={errorId}>
              Choose whether the applicant retakes the interview.
            </StatusLine>
          )}
          {refusal && (
            <Note tone="bad" role="alert">
              {refusal}
            </Note>
          )}
        </FieldStack>
      </Sheet>
    </>
  )
}

function RejectReopening({ leadId, requestId, studentName, admissionNumber }: DecideReopeningProps) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [missing, setMissing] = useState(false)
  const { refusal, setRefusal, pending, send } = useDecision()
  const reasonId = useId()
  const hintId = useId()
  const errorId = useId()
  const formId = useId()

  function changeOpen(next: boolean) {
    setOpen(next)
    if (!next) {
      setMissing(false)
      setRefusal(null)
    }
  }

  function reject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (reason.trim() === "") return setMissing(true)
    send(() => rejectReopeningAction(leadId, requestId, reason), () => {
      setOpen(false)
      setReason("")
    })
  }

  return (
    <>
      <Button variant="ghost" size="small" onClick={() => changeOpen(true)}>
        Reject
      </Button>
      <Sheet
        open={open}
        onOpenChange={changeOpen}
        busy={pending}
        title={`Reject reopening ${studentName}?`}
        hint={
          <>
            {admissionNumber}. The application stays closed. The person who asked reads your reason on the application.
          </>
        }
        closeLabel="Close"
        foot={
          <>
            <Button type="submit" form={formId} variant="bad" size="wide" pending={pending}>
              {pending ? "Rejecting…" : "Reject request"}
            </Button>
            <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={pending || undefined}>
              Cancel
            </Button>
          </>
        }
      >
        <FieldStack as="form" narrow id={formId} onSubmit={reject} noValidate>
          <FieldGroup>
            <label htmlFor={reasonId} className="sr-only">
              Why is it rejected?
            </label>
            <TextArea
              id={reasonId}
              placeholder="Why is it rejected?"
              value={reason}
              maxLength={REOPENING_REASON_MAX}
              onChange={(event) => {
                setReason(event.target.value)
                setMissing(false)
              }}
              aria-invalid={missing || undefined}
              aria-describedby={missing ? `${hintId} ${errorId}` : hintId}
            />
            <FieldHint id={hintId}>
              Required.
            </FieldHint>
          </FieldGroup>
          {missing && (
            <StatusLine id={errorId}>
              Write why the request is rejected.
            </StatusLine>
          )}
          {refusal && (
            <Note tone="bad" role="alert">
              {refusal}
            </Note>
          )}
        </FieldStack>
      </Sheet>
    </>
  )
}
