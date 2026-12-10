"use client"

import { useId, useState, useTransition } from "react"

import { FatherNameBoxes, type FatherName } from "@/components/guided-form/names"
import { Button, ButtonRow, EmptyValue, FieldStack, InPlaceForm, KeyValueList, SchoolFields, StatusLine, Tag, TextLink, toast, useSchoolFields } from "@/components/kit"
import { OUTSIDE_TANZANIA } from "@/lib/places"
import { orLost, SAVE_LOST } from "@/lib/save"
import type { LeadPreviousSchool } from "@/lib/services/lead-details"
import type { LeadClass } from "@/lib/services/leads"

import { NO_SCHOOL_ASKED, REGIONS } from "../../check-in/new/model"
import { useFatherNameFlow } from "./father-flow"
import { savePreviousSchool } from "./sibling-actions"
import { useRefreshed } from "./sibling-group"
import type { SiblingPerson } from "./sibling-read"
import "./lead.css"

// The father's full name and the previous school under Student, on the lead
// record and in the Applicants side sheet (#310), each with its Edit (or
// Add) for staff with leads.edit. A father's name close to a sibling's asks
// "One name, or two?" before anything is saved; one that no longer matches
// says what changed and offers the Sibling request (father-flow.tsx).

const NAME_LABELS = { first: "First name", middle: "Middle name", last: "Last name" }

export const clean = (part: string) => part.trim().replace(/\s+/g, " ").toUpperCase()
export const norm = (name: string | null) =>
  (name ?? "")
    .toLowerCase()
    .replace(/[.,'’-]/g, "")
    .replace(/\s+/g, " ")
    .trim()

// Three boxes from a stored name: the first word, the middle words, the last.
export function partsOf(name: string | null): FatherName {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { fatherFirst: "", fatherMiddle: "", fatherLast: "" }
  if (words.length === 1) return { fatherFirst: words[0], fatherMiddle: "", fatherLast: "" }
  return { fatherFirst: words[0], fatherMiddle: words.slice(1, -1).join(" "), fatherLast: words[words.length - 1] }
}

export function FatherNameRow({
  leadId,
  studentName,
  father,
  enrolled,
  // The sibling a request compares with, for the request after a change.
  compareWith,
  canEdit,
  onChanged,
}: {
  leadId: string
  studentName: string
  father: string | null
  enrolled: boolean
  compareWith: SiblingPerson | null
  canEdit: boolean
  onChanged?: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [parts, setParts] = useState<FatherName>(() => partsOf(father))
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const { send, pending, sheets } = useFatherNameFlow({
    leadId,
    studentName,
    father,
    enrolled,
    compareWith,
    onChanged,
    onSaved: ({ message }) => {
      setEditing(false)
      if (message) toast(message)
    },
    onRefused: setError,
  })

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const typed = [parts.fatherFirst, parts.fatherMiddle, parts.fatherLast].map(clean)
    if (typed.some((part) => part === "")) return setError("Type all three of the father’s names.")
    const name = typed.join(" ")
    if (norm(name) === norm(father)) {
      setEditing(false)
      toast("Nothing changed.")
      return
    }
    setError(null)
    send(name)
  }

  return (
    <FieldStack>
      <KeyValueList
        items={[
          {
            key: "Father’s full name",
            value: (
              <>
                {father ? <span>{father}</span> : <EmptyValue />}
                {canEdit && !editing && (
                  <TextLink
                    aria-label="Edit father’s full name"
                    onClick={() => {
                      setParts(partsOf(father))
                      setError(null)
                      setEditing(true)
                    }}
                  >
                    Edit
                  </TextLink>
                )}
              </>
            ),
          },
        ]}
      />
      {editing && (
        <InPlaceForm noValidate onSubmit={submit} aria-label="Edit father’s full name">
          <FatherNameBoxes
            id={`${leadId}-father`}
            labels={NAME_LABELS}
            value={parts}
            onChange={(value) => {
              setParts(value)
              setError(null)
            }}
            invalid={error ? { fatherFirst: !parts.fatherFirst.trim(), fatherMiddle: !parts.fatherMiddle.trim(), fatherLast: !parts.fatherLast.trim() } : undefined}
            aria-describedby={error ? errorId : undefined}
            maxLength={60}
          />
          {error && (
            <StatusLine id={errorId}>
              {error}
            </StatusLine>
          )}
          <ButtonRow>
            <Button type="submit" size="small" pending={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button variant="ghost" size="small" aria-disabled={pending || undefined} onClick={() => !pending && setEditing(false)}>
              Cancel
            </Button>
          </ButtonRow>
        </InPlaceForm>
      )}
      {sheets}
    </FieldStack>
  )
}

const schoolLine = (school: Extract<LeadPreviousSchool, { kind: "school" }>) =>
  `${school.name} · ${school.type === "private" ? "Private" : "Public"} · ${school.region === OUTSIDE_TANZANIA && school.country ? school.country : school.region}`

// The region and the country, as Check in and the Family sheet ask them (#508 step 1, #511).
// The applicant record asks for both at once.
const BOTH_MISSING = "Choose private or public, and the region."

export function PreviousSchoolRow({
  leadId,
  className,
  school,
  canEdit,
  onChanged,
}: {
  leadId: string
  className: LeadClass
  school: LeadPreviousSchool
  canEdit: boolean
  onChanged?: () => void
}) {
  const asked = !NO_SCHOOL_ASKED.includes(className)
  const known = school?.kind === "school" ? school : null
  const [editing, setEditing] = useState(false)
  const fields = useSchoolFields(known)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const refreshed = useRefreshed(onChanged)
  const errorId = useId()
  const nameId = useId()

  function open() {
    fields.reset()
    setError(null)
    setEditing(true)
  }

  function save(input: Parameters<typeof savePreviousSchool>[1], message: string) {
    setError(null)
    startTransition(async () => {
      const outcome: Awaited<ReturnType<typeof savePreviousSchool>> = await orLost(() => savePreviousSchool(leadId, input), { status: "refused", message: SAVE_LOST })
      if (outcome.status === "refused") return setError(outcome.message)
      setEditing(false)
      toast(message)
      refreshed()
    })
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Saved in capitals, as Check in and the Family sheet save it. The lead's rule (#511): another school or a new
    // region abroad needs its country picked, the saved one again included; private or public alone keeps the saved
    // one, or none on a school saved before the country list.
    const checked = fields.check({ type: BOTH_MISSING, region: BOTH_MISSING })
    if (!checked.ok) return setError(checked.problem)
    // Private or public alone sends no country: the record keeps the one stored, a colleague's correction included.
    save(
      { kind: "school", name: checked.savedName, type: checked.type, region: checked.region, ...(checked.sendCountry && checked.country ? { country: checked.country } : {}) },
      "Previous school saved.",
    )
  }

  return (
    <FieldStack>
      <KeyValueList
        items={[
          {
            key: "Previous school",
            value: (
              <>
                {!asked ? (
                  <span className="kit-quiet">Not asked below STD 2</span>
                ) : known ? (
                  <span>{schoolLine(known)}</span>
                ) : school?.kind === "not-known" ? (
                  <Tag tone="wait">Not known yet</Tag>
                ) : (
                  <Tag tone="bad">Missing</Tag>
                )}
                {asked && canEdit && !editing && (
                  <TextLink aria-label={known ? "Edit previous school" : "Add previous school"} onClick={open}>
                    {known ? "Edit" : "Add"}
                  </TextLink>
                )}
              </>
            ),
          },
        ]}
      />
      {editing && (
        <InPlaceForm noValidate onSubmit={submit} aria-label="Previous school">
          <SchoolFields school={fields} id={nameId} regions={REGIONS} errorId={error ? errorId : undefined} onChange={() => setError(null)} />
          {error && (
            <StatusLine id={errorId}>
              {error}
            </StatusLine>
          )}
          <ButtonRow>
            <Button type="submit" size="small" pending={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button variant="ghost" size="small" aria-disabled={pending || undefined} onClick={() => !pending && setEditing(false)}>
              Cancel
            </Button>
          </ButtonRow>
          <TextLink className="fs-nk" onClick={() => !pending && save({ kind: "not-known" }, "Saved as Not known yet.")}>
            Not known yet
          </TextLink>
        </InPlaceForm>
      )}
    </FieldStack>
  )
}
