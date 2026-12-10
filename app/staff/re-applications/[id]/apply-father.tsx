"use client"

import { useId, useState } from "react"

import { Button, ButtonRow, CellNote, FieldError, toast } from "@/components/kit"
import { sameFatherName } from "@/lib/names"

import { useFatherNameFlow } from "../../applicants/[id]/father-flow"
import "../re-applications.css"
import { applyFatherAction } from "./apply-father-actions"

// Apply on the Father's full name row (#421; prototype R7iqdhBfR5fPRu12jTbxMz).
// It saves the name the family sent as the lead record's Edit does: a name
// close to a sibling's asks "One name, or two?" first, and one that would take
// the child out of the sibling count asks before anything is saved. Once the
// lead holds the name the page refreshes and the row matches: the button goes
// (`offered` false) but this stays, so a sheet that follows the save stays open.
export function ApplyFatherName({
  reApplicationId,
  leadId,
  studentName,
  sent,
  enrolled,
  pronoun,
  offered,
}: {
  reApplicationId: string
  leadId: string
  studentName: string
  // The father's full name the family sent.
  sent: string
  enrolled: boolean
  // "She" or "He", when the student's Boy / Girl answer is known.
  pronoun: string | null
  // Apply is offered: the lead does not hold the name sent.
  offered: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  // The desk kept the sibling's spelling, or sent a Sibling request: said
  // under the row until the page is opened again.
  const [kept, setKept] = useState(false)
  const [requested, setRequested] = useState(false)
  const errorId = useId()
  const { send, pending, sheets } = useFatherNameFlow({
    leadId,
    studentName,
    father: sent,
    enrolled,
    compareWith: null,
    asSent: true,
    pronoun,
    saver: (_name, answer, siblingFather, confirmed) => applyFatherAction(reApplicationId, answer, siblingFather, confirmed),
    onSaved: ({ father, message }) => {
      setKept(!sameFatherName(father, sent))
      if (message) toast(message, { tone: "good" })
    },
    onRefused: setError,
    onRequestSent: () => setRequested(true),
  })

  return (
    <ButtonRow stack className="ra-apply">
      {kept && offered && <CellNote>Kept the name on file</CellNote>}
      {offered && (
        <Button
          size="small"
          variant="ghost"
          onClick={() => {
            setError(null)
            send(sent)
          }}
          pending={pending}
          aria-label="Apply Father’s full name"
          aria-describedby={error ? errorId : undefined}
        >
          {pending ? "Applying…" : "Apply"}
        </Button>
      )}
      {requested && <CellNote>Sibling request sent</CellNote>}
      {error && <FieldError id={errorId} message={error} alignStart small />}
      {sheets}
    </ButtonRow>
  )
}
