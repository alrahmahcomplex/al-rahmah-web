"use client"

import { useId, useState } from "react"

import { Card, ChoiceTiles, Field, FieldHint, FieldLegend, LiveName, NamePair } from "@/components/kit"

// The quiet line under a field and the name over a group of choices on the
// staff sheets (FieldHint, FieldLegend), the whole name as it is typed
// (LiveName) and two names side by side (NamePair).

export function FieldHintCard() {
  const id = useId()
  const [kind, setKind] = useState<string | null>("day")
  const [note, setNote] = useState("")
  return (
    <Card id="field-hint" title="Hint line and choice name">
      <div className="flex max-w-md flex-col gap-1.5">
        <Field value={note} onChange={(event) => setNote(event.target.value)} placeholder="Reason for the change" aria-label="Reason for the change" aria-describedby={`${id}-hint`} />
        <FieldHint id={`${id}-hint`}>The family sees this reason in the message.</FieldHint>
      </div>
      <div className="mt-4 max-w-md">
        <ChoiceTiles
          name={`${id}-kind`}
          layout="pair"
          legend={<FieldLegend>Day or boarding</FieldLegend>}
          options={[
            { value: "day", label: "Day" },
            { value: "boarding", label: "Boarding" },
          ]}
          value={kind}
          onChange={setKind}
        />
      </div>
      <div className="mt-4 flex max-w-md flex-col gap-2">
        <FieldLegend as="p" look="question">
          Where do the 6 go?
        </FieldLegend>
        <FieldLegend as="p" look="quiet">
          Who brought the student?
        </FieldLegend>
      </div>
      <p className="kp-spec">
        The hint (<code>FieldHint</code>): 12.5px Slate Quiet at 1.4, no margin, under the field it explains; give the field <code>aria-describedby</code> its id. On a
        tinted box it takes the box&apos;s <code>--kit-quiet</code>. <code>as=&quot;span&quot;</code> puts it in a line of a list. The choice name
        (<code>FieldLegend</code>): 13px Geist 600 Ink, as the <code>legend</code> of <code>ChoiceTiles</code>, <code>as=&quot;p&quot;</code> over a row of chips, or{" "}
        <code>as=&quot;label&quot;</code> with <code>htmlFor</code> over one field whose box has no name inside (Delete records).
        <code>look=&quot;question&quot;</code> is a sheet&apos;s question over its choices, Exo 800 italic 17px Indigo (Seats&apos; stream sheets);{" "}
        <code>look=&quot;quiet&quot;</code> a quiet 14px question over a pair of choices (Family&apos;s custodian and detail sheets, the record&apos;s father&apos;s school).
      </p>
    </Card>
  )
}

export function LiveNameCard() {
  const [first, setFirst] = useState("NEEMA")
  const name = first.trim() === "" ? "" : `${first.trim().toUpperCase()} JUMA MRISHO`
  return (
    <Card id="live-name" title="Live name line">
      <div className="flex max-w-md flex-col gap-1.5">
        <Field value={first} onChange={(event) => setFirst(event.target.value)} placeholder="Student’s name" aria-label="Student’s name" />
        <LiveName label="Student’s full name:" name={name} />
      </div>
      <p className="kp-spec">
        <code>LiveName</code>: the whole name as it is typed, under the name boxes. 13.5px Ink Soft, the name 600 Ink with its letters 0.02em apart. Empty, it keeps
        its line of room, so the form doesn&apos;t jump at the first letter; clear the box above to see it. Screen readers hear each change. Register students and the
        Family page&apos;s Change the name.
      </p>
    </Card>
  )
}

export function NamePairCard() {
  return (
    <Card id="name-pair" title="Two names side by side">
      <div className="max-w-md">
        <NamePair a={{ label: "On this application", name: "HAMISI JUMA ALLY" }} b={{ label: "YUSUF’s father", name: "HAMISI J. ALLY" }} />
      </div>
      <p className="kp-spec">
        <code>NamePair</code>: two names to compare, each 15px under its small 13px Ink Soft label, in a 0.75px Indigo outline with 20px corners and a dashed
        line between. Register students&apos; typing-mistake sheets, and the applicant record&apos;s sibling group and father&apos;s name sheets.
      </p>
    </Card>
  )
}
