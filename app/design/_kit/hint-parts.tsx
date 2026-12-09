"use client"

import { useId, useState } from "react"

import { Card, ChoiceTiles, Field, FieldHint, FieldLegend } from "@/components/kit"

// The quiet line under a field and the name over a group of choices on the
// staff sheets (FieldHint, FieldLegend).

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
      <p className="kp-spec">
        The hint (<code>FieldHint</code>): 12.5px Slate Quiet at 1.4, no margin, under the field it explains; give the field <code>aria-describedby</code> its id. On a
        tinted box it takes the box&apos;s <code>--kit-quiet</code>. <code>as=&quot;span&quot;</code> puts it in a line of a list. The choice name
        (<code>FieldLegend</code>): 13px Geist 600 Ink, as the <code>legend</code> of <code>ChoiceTiles</code>, or <code>as=&quot;p&quot;</code> over a row of chips.
      </p>
    </Card>
  )
}
