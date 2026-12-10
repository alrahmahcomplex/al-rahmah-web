"use client"

import { useRouter } from "next/navigation"
import { useId, useState, useTransition } from "react"

import { Button, ButtonRow, DateField, FieldGroup, FieldHint, FieldStack, Note, ReadWithEdit } from "@/components/kit"
import { SAVE_LOST } from "@/lib/save"
import type { AcademicYearField } from "@/lib/services/fees"

import { saveAcademicYear } from "./actions"
import type { AcademicYearOutcome } from "./outcome"

type Refused = Extract<AcademicYearOutcome, { status: "refused" }>

const LOST_REQUEST: Refused = {
  status: "refused",
  field: null,
  message: SAVE_LOST,
}

// The Academic-year start for the Admissions Manager: the read-only view with
// Edit start, or the form. Seats are set in streams, on the Seats screen
// (#449).
export function AcademicYearEditor({
  year,
  start,
  children,
}: {
  year: number
  start: string | null
  children: React.ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  if (editing) {
    return (
      <AcademicYearForm
        year={year}
        start={start}
        onSaved={() => {
          setEditing(false)
          setSaved("Start saved.")
        }}
        onCancel={() => setEditing(false)}
      />
    )
  }

  return (
    <ReadWithEdit
      editLabel="Edit start"
      saved={saved}
      onEdit={() => {
        setSaved(null)
        setEditing(true)
      }}
    >
      {children}
    </ReadWithEdit>
  )
}

function AcademicYearForm({
  year,
  start,
  onSaved,
  onCancel,
}: {
  year: number
  start: string | null
  onSaved: () => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(start ?? "")
  const [refusal, setRefusal] = useState<Refused | null>(null)
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const startId = useId()
  const invalid = (field: AcademicYearField) => refusal?.field === field || undefined

  function save() {
    setRefusal(null)
    startTransition(async () => {
      let outcome: AcademicYearOutcome
      try {
        // What the form opened with, so the save is refused rather than
        // undoing a change someone else made since.
        outcome = await saveAcademicYear(year, { start: draft === "" ? null : draft }, { start })
      } catch {
        outcome = LOST_REQUEST
      }
      if (outcome.status === "saved") onSaved()
      else setRefusal(outcome)
      // Brings in the newer values, which show once the form is cancelled.
      if (outcome.status === "refused" && outcome.stale) router.refresh()
    })
  }

  return (
    <FieldStack
      as="form"
      narrow
      aria-label={`Academic year ${year}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <FieldGroup>
        <DateField
          id={startId}
          label="Starts"
          aria-label="Academic-year start"
          min={`${year}-01-01`}
          max={`${year}-01-31`}
          value={draft}
          onChange={setDraft}
          invalid={invalid("academic_year_start")}
          aria-describedby={`${startId}-hint`}
        />
        <FieldHint id={`${startId}-hint`}>
          A date in January {year}.
        </FieldHint>
      </FieldGroup>

      {refusal && (
        <Note tone="bad" role="alert">
          {refusal.message} Nothing was saved.
        </Note>
      )}
      <ButtonRow>
        <Button type="submit" pending={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
      </ButtonRow>
    </FieldStack>
  )
}
