"use client"

import { useId, useState } from "react"

import { CapitalsBox, ChangeLink, ChoiceTiles, cleanName, LastNameChoice, ProgressBar, StudentNameBoxes, TypeAheadField, type StudentName } from "@/components/guided-form"
import { Icon } from "@/components/icons"
import { Button, Card, FieldError, LiveName, SchoolFields, useSchoolFields } from "@/components/kit"
import { studentFullName, type LastNameFrom } from "@/lib/names"
import { COUNTRY_NAMES, OUTSIDE_TANZANIA, regionsOutsideFirst } from "@/lib/places"

import { REGIONS } from "./fixtures"

// The parts Register students and Check-in use from prototype v50 to v55
// (#511), and the Admission form's bar (#513), with the prototype's own
// words. Nothing is saved.

const NAME_LABELS = { first: "First name", middle: "Middle name", last: "Last name" }
const LAST_NAME = { group: "Student’s last name", last: "Father’s last name", middle: "Father’s middle name" }
const OUTSIDE = "Outside Tanzania (Other Country)"
const REGION_OPTIONS = regionsOutsideFirst(REGIONS).map((r) => ({ value: r, label: r === OUTSIDE_TANZANIA ? OUTSIDE : r }))
const COUNTRY_OPTIONS = COUNTRY_NAMES.map((c) => ({ value: c, label: c }))

const listLabels = (one: string, many: string) => ({
  field: one[0].toUpperCase() + one.slice(1),
  placeholder: `Type or choose a ${one}`,
  showAll: `Show all ${many}`,
  search: `Search ${many}`,
  list: many[0].toUpperCase() + many.slice(1),
  none: (q: string) => `No ${one} matches “${q}”.`,
})

export function LastNameCard() {
  const id = useId()
  const [name, setName] = useState<StudentName>({ firstName: "NEEMA", fatherFirst: "JUMA", fatherMiddle: "SALIM", fatherLast: "MRISHO" })
  const [from, setFrom] = useState<LastNameFrom>("father_last")
  const full = studentFullName({ ...name, fatherMiddle: cleanName(name.fatherMiddle), fatherLast: cleanName(name.fatherLast) }, from)
  return (
    <Card id="last-name" title="Last-name choice">
      <p className="kp-spec">Some students use the father’s middle name as their last name. Once his middle and last names are in, the form asks which one; his last name is picked to start with.</p>
      <div className="flex flex-col gap-3">
        <StudentNameBoxes id={id} labels={{ ...NAME_LABELS, student: "Student’s name", father: "Father’s name" }} value={name} onChange={setName} required={false} />
        <LastNameChoice name={`${id}-ln`} father={name} value={from} onChange={setFrom} labels={LAST_NAME} />
        <LiveName label="Student’s full name:" name={full.trim()} />
      </div>
    </Card>
  )
}

export function PlaceListsCard() {
  const [school, setSchool] = useState("")
  const [region, setRegion] = useState("")
  const [country, setCountry] = useState("")
  const out = region === OUTSIDE_TANZANIA
  return (
    <Card id="type-ahead" title="Type-ahead list: region and country">
      <p className="kp-spec">
        Typing shows the best match as faint text; Right arrow, Tab or Enter takes it, and Space does when only one fits. The arrow opens the list over the page with a search box.
        Only these two lists go A to Z.
      </p>
      <div className="flex flex-col gap-3">
        <CapitalsBox value={school} onValueChange={setSchool} placeholder="School name" aria-label="School name" />
        <TypeAheadField
          options={REGION_OPTIONS}
          pinned={OUTSIDE_TANZANIA}
          value={region}
          onValueChange={(v) => {
            setRegion(v)
            if (v !== OUTSIDE_TANZANIA) setCountry("")
          }}
          lead={() => <Icon name="pin" size={16} />}
          labels={listLabels("region", "regions")}
        />
        {out && (
          <TypeAheadField
            options={COUNTRY_OPTIONS}
            value={country}
            onValueChange={setCountry}
            flags
            labels={listLabels("country", "countries")}
          />
        )}
        <p className="kp-spec" aria-live="polite">
          {region ? `Saved: ${[school.trim(), region, out ? country || "a country is needed" : ""].filter(Boolean).join(" · ")}` : "Nothing picked yet."}
        </p>
      </div>
    </Card>
  )
}

export function TwoChoicesCard() {
  const id = useId()
  const [who, setWho] = useState<string | null>(null)
  return (
    <Card id="two-choices" title="Two big choices">
      <p className="kp-spec">One question first, as two big buttons, each with a line under it. Nothing else shows until one is picked.</p>
      <ChoiceTiles
        name={`${id}-who`}
        layout="pair"
        legend={<span className="sr-only">Who is the custodian</span>}
        value={who}
        onChange={setWho}
        options={[
          { value: "father", label: "The father", description: "JUMA SALIM MRISHO" },
          { value: "else", label: "Someone else", description: "Mother, guardian or another person" },
        ]}
      />
    </Card>
  )
}

/** The Admission form's bar (#513, prototype v55): from the second question on, Start over on the right and the section chip centred above. */
export function ChipUpBarCard() {
  const [step, setStep] = useState(0)
  const groups = [
    { label: "Student", steps: 4, done: Math.min(step, 4) },
    { label: "Custodian", steps: 3, done: Math.max(0, Math.min(step - 4, 3)) },
  ]
  const activeGroup = step < 4 ? 0 : 1
  return (
    <Card id="stepper-reset" title="Stepper: Start over on the right">
      <p className="kp-spec">
        The parents’ form: on the first question Start over holds the left slot. From the second on, Back takes it, Start over moves to the right and the section chip sits centred above the bar (<code>chipUp</code> with <code>endReset</code>). Staff forms leave <code>chipUp</code> off.
      </p>
      <ProgressBar
        className="kp-static"
        groups={groups}
        activeGroup={activeGroup}
        canBack={step > 0}
        onBack={() => setStep((n) => Math.max(0, n - 1))}
        canReset
        endReset
        chipUp
        onReset={() => setStep(0)}
        labels={{ back: "Back", reset: "Start over" }}
        status=""
      />
      <ChangeLink className="self-start" onClick={() => setStep((n) => Math.min(6, n + 1))}>
        Next question
      </ChangeLink>
    </Card>
  )
}

export function SchoolFieldsCard() {
  const id = useId()
  const sheet = useSchoolFields({ name: "TUMAINI PRIMARY", type: "private", region: "Dar es Salaam" })
  const guided = useSchoolFields(null)
  const [problem, setProblem] = useState("")
  const [saved, setSaved] = useState("")
  return (
    <Card id="school-fields" title="Previous school fields">
      <div className="kp-school">
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            const checked = sheet.check()
            setProblem(checked.ok ? "" : checked.problem)
            setSaved(checked.ok ? [checked.savedName, checked.type, checked.region, checked.country].filter(Boolean).join(" · ") : "")
          }}
        >
          <SchoolFields school={sheet} id={`${id}-sheet`} regions={REGIONS} errorId={problem ? `${id}-error` : undefined} onChange={() => setProblem("")} />
          <FieldError id={`${id}-error`} message={problem || undefined} />
          <Button type="submit" variant="ghost" size="small" className="self-center">
            Check
          </Button>
          <p className="kp-spec" aria-live="polite">
            {saved ? `Would save: ${saved}` : "Change the school, then Check."}
          </p>
        </form>
        <div className="flex flex-col gap-3.5">
          <SchoolFields school={guided} id={`${id}-guided`} regions={REGIONS} guided />
        </div>
      </div>
      <p className="kp-spec">
        <code>SchoolFields</code> with <code>useSchoolFields(saved)</code>: the name in capitals, Private or Public, the region type-ahead, and the country
        type-ahead once the region is Outside Tanzania. Together, 44px, in the Family sheet and on the applicant record (left); one at a time, 52px, in Check in
        (<code>guided</code>, right). <code>check()</code> gives the first thing missing, or the answer to save; another school abroad needs its country picked
        again. The form around the fields keeps its own error line, buttons and Not known yet.
      </p>
    </Card>
  )
}

