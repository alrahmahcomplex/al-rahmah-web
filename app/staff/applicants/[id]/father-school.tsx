"use client"

import { useId, useMemo, useState, useTransition } from "react"

import { Icon as GuidedIcon, TypeAheadField } from "@/components/guided-form"
import { FatherNameBoxes, type FatherName } from "@/components/guided-form/names"
import { Button, ChoiceTiles, Field, KeyValueList, StatusLine, Tag, TextLink, toast } from "@/components/kit"
import { countriesSavedFirst, countryNeed, OUTSIDE_TANZANIA, regionsOutsideFirst, sameSchoolName, schoolChanged, schoolKey } from "@/lib/places"
import { orLost, SAVE_LOST } from "@/lib/save"
import type { LeadPreviousSchool, PreviousSchoolType } from "@/lib/services/lead-details"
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
    <div className="fs-row">
      <KeyValueList
        items={[
          {
            key: "Father’s full name",
            value: (
              <>
                {father ? <span>{father}</span> : <Tag tone="line">Not recorded yet</Tag>}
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
        <form noValidate onSubmit={submit} className="fs-form" aria-label="Edit father’s full name">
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
          <div className="lr-acts fs-acts">
            <Button type="submit" size="small" pending={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button variant="ghost" size="small" aria-disabled={pending || undefined} onClick={() => !pending && setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {sheets}
    </div>
  )
}

const schoolLine = (school: Extract<LeadPreviousSchool, { kind: "school" }>) =>
  `${school.name} · ${school.type === "private" ? "Private" : "Public"} · ${school.region === OUTSIDE_TANZANIA && school.country ? school.country : school.region}`

// The region, as Check in and the Family sheet ask it (#508 step 1).
const REGION_OPTIONS = regionsOutsideFirst(REGIONS).map((r) => ({ value: r, label: r === OUTSIDE_TANZANIA ? "Outside Tanzania (Other Country)" : r }))
const REGION_LABELS = {
  field: "Which region is the school in?",
  placeholder: "Type or choose a region",
  showAll: "Show all regions",
  search: "Search regions",
  list: "Regions",
  none: (q: string) => `No region matches “${q}”.`,
}

// The country of a school Outside Tanzania, as on the Family page (#511).
const COUNTRY_LABELS = {
  field: "Which country is the school in?",
  placeholder: "Type or choose a country",
  showAll: "Show all countries",
  search: "Search countries",
  list: "Countries",
  none: (q: string) => `No country matches “${q}”.`,
}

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
  const [name, setName] = useState(known?.name ?? "")
  const [type, setType] = useState<PreviousSchoolType | null>(known?.type ?? null)
  const [region, setRegion] = useState<string | null>(known?.region ?? null)
  const [country, setCountry] = useState(known?.country ?? "")
  // The school staff last picked a country for (it counts for that school only), and whether they typed in the box (#511).
  const [countryPickedFor, setCountryPickedFor] = useState<string | null>(null)
  const [countryTouched, setCountryTouched] = useState(false)
  const countryOptions = useMemo(() => countriesSavedFirst(known?.country).map((c) => ({ value: c, label: c })), [known?.country])
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const refreshed = useRefreshed(onChanged)
  const errorId = useId()
  const nameId = useId()

  function open() {
    setName(known?.name ?? "")
    setType(known?.type ?? null)
    setRegion(known?.region ?? null)
    setCountry(known?.country ?? "")
    setCountryPickedFor(null)
    setCountryTouched(false)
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
    const n = name.trim().replace(/\s+/g, " ")
    if (n.length < 2) return setError("Type the school’s name.")
    if (!type || !region) return setError("Choose private or public, and the region.")
    const out = region === OUTSIDE_TANZANIA
    // The lead's rule (#511): another school or a new region abroad needs its country picked, the saved one again
    // included; private or public alone keeps the saved one, or none on a school saved before the country list.
    const need = countryNeed({ saved: known, name: n, region, country, pickedFor: countryPickedFor, touched: countryTouched })
    if (need === "missing") return setError("Choose the country from the list.")
    if (need === "again") return setError("Choose the country again for the new school.")
    // The same name in other capitals is the same school: the record keeps it as it is.
    const savedName = known && sameSchoolName(n, known.name) ? known.name : n
    // Private or public alone sends no country: the record keeps the one stored, a colleague's correction included.
    const sendCountry = out && !!country && (schoolChanged(known, n, region) || countryTouched)
    save({ kind: "school", name: savedName, type, region, ...(sendCountry ? { country } : {}) }, "Previous school saved.")
  }

  return (
    <div className="fs-row">
      <KeyValueList
        items={[
          {
            key: "Previous school",
            value: (
              <>
                {!asked ? (
                  <span className="lr-quiet">Not asked below STD 2</span>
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
        <form noValidate onSubmit={submit} className="fs-form" aria-label="Previous school">
          <Field
            id={nameId}
            size="compact"
            alignStart
            placeholder="School name"
            aria-label="School name"
            autoComplete="off"
            maxLength={120}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError(null)
            }}
          />
          <ChoiceTiles
            name={`${leadId}-school-type`}
            layout="two"
            legend={<span className="sr-only">Private or public</span>}
            options={[
              { value: "private", label: "Private" },
              { value: "public", label: "Public" },
            ]}
            value={type}
            onChange={(value) => {
              setType(value as PreviousSchoolType)
              setError(null)
            }}
          />
          <TypeAheadField
            id={`${nameId}-region`}
            compact
            options={REGION_OPTIONS}
            pinned={OUTSIDE_TANZANIA}
            value={region ?? ""}
            onValueChange={(next) => {
              setRegion(next || null)
              // Only a region in Tanzania clears the country: retyping Outside Tanzania keeps it.
              if (next !== "" && next !== OUTSIDE_TANZANIA) setCountry("")
              setError(null)
            }}
            lead={() => <GuidedIcon name="pin" small />}
            labels={REGION_LABELS}
          />
          {region === OUTSIDE_TANZANIA && (
            // Typing in the country box counts as changing it, even when the text matches no country yet.
            <div
              className="contents"
              // The list's search box sends its typing here too, through the portal: only the country box counts.
              onInput={(e) => {
                if (e.target instanceof HTMLElement && e.target.id === `${nameId}-country`) setCountryTouched(true)
              }}
            >
              <TypeAheadField
                id={`${nameId}-country`}
                compact
                options={countryOptions}
                pinned={known?.country}
                value={country}
                onValueChange={(next) => {
                  setCountry(next)
                  setCountryTouched(true)
                  if (next) setCountryPickedFor(schoolKey(name, region ?? ""))
                  setError(null)
                }}
                flags
                labels={COUNTRY_LABELS}
              />
            </div>
          )}
          {error && (
            <StatusLine id={errorId}>
              {error}
            </StatusLine>
          )}
          <div className="lr-acts fs-acts">
            <Button type="submit" size="small" pending={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button variant="ghost" size="small" aria-disabled={pending || undefined} onClick={() => !pending && setEditing(false)}>
              Cancel
            </Button>
          </div>
          <TextLink className="fs-nk" onClick={() => !pending && save({ kind: "not-known" }, "Saved as Not known yet.")}>
            Not known yet
          </TextLink>
        </form>
      )}
    </div>
  )
}
