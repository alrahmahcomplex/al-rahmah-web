"use client"

import { useMemo, useState, type ReactNode } from "react"

import { CapitalsBox, cleanName, Hint, Reveal, TypeAheadField } from "@/components/guided-form"
import { Icon } from "@/components/icons"
import { countriesSavedFirst, countryNeed, OUTSIDE_TANZANIA, regionOptions, sameSchoolName, schoolChanged, schoolKey, schoolPlaceLabels } from "@/lib/places"

import { ChoiceTiles } from "./choices"
import { Field } from "./field"
import { FieldLegend } from "./field-hint"
import { GuidedReveal } from "./guided-task"
import "./kit.css"

// The previous school's fields (#508, step 2 prototype: the same fields
// everywhere): the name in capitals, Private or Public, the region type-ahead,
// and the country type-ahead when the region is Outside Tanzania. Check in asks
// them one at a time (`guided`); the Family sheet and the applicant record show
// them together.

export type SchoolType = "private" | "public"

/** A school on file: what the fields start from. */
export type SchoolOnFile = { name: string; type: SchoolType; region: string; country?: string | null }

/** What the fields say is missing, in the order they are checked. */
export type SchoolProblems = { name: string; type: string; region: string; country: string; countryAgain: string }

export const SCHOOL_PROBLEMS: SchoolProblems = {
  name: "Type the school’s name.",
  type: "Choose private or public.",
  region: "Choose the region from the list.",
  country: "Choose the country from the list.",
  countryAgain: "Choose the country again for the new school.",
}

export type SchoolCheck =
  | { ok: false; problem: string }
  | {
      ok: true
      /** In capitals, spaces tidied. */
      name: string
      /** The name on file when only its capitals or spacing changed, so the record keeps it as it is. */
      savedName: string
      type: SchoolType
      region: string
      /** The country when the region is Outside Tanzania and one is chosen. */
      country: string | null
      /** Whether a save sends the country: another school, or a country picked or typed. Private or public alone keeps the one stored. */
      sendCountry: boolean
    }

const REGION_LABELS = schoolPlaceLabels("region", "regions")
const COUNTRY_LABELS = schoolPlaceLabels("country", "countries")

/**
 * The previous school's answer as staff edit it, for `SchoolFields`. Changing
 * the region to one in Tanzania clears the country. `check()` gives the first
 * thing missing, or the answer to save; a school Outside Tanzania needs its
 * country picked when it is another school or a new region (`countryNeed`).
 */
export function useSchoolFields(saved: SchoolOnFile | null | undefined) {
  const start = () => ({
    name: saved?.name ? saved.name.toUpperCase() : "",
    type: saved?.type ?? null,
    region: saved?.region ?? "",
    country: saved?.region === OUTSIDE_TANZANIA ? (saved.country ?? "") : "",
  })
  const [answer, setAnswer] = useState<{ name: string; type: SchoolType | null; region: string; country: string }>(start)
  // The school staff last picked a country for (it counts for that school only), and whether they typed in the country box.
  const [pickedFor, setPickedFor] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)
  const countryOptions = useMemo(() => countriesSavedFirst(saved?.country).map((c) => ({ value: c, label: c })), [saved?.country])
  const out = answer.region === OUTSIDE_TANZANIA

  return {
    saved,
    ...answer,
    out,
    countryOptions,
    setName: (name: string) => setAnswer((now) => ({ ...now, name })),
    setType: (type: SchoolType) => setAnswer((now) => ({ ...now, type })),
    // Only a region in Tanzania clears the country: retyping Outside Tanzania keeps it.
    setRegion: (region: string) => setAnswer((now) => ({ ...now, region, country: region !== "" && region !== OUTSIDE_TANZANIA ? "" : now.country })),
    setCountry: (country: string) => {
      setAnswer((now) => ({ ...now, country }))
      setTouched(true)
      if (country) setPickedFor(schoolKey(answer.name, answer.region))
    },
    /** Typing in the country box counts as changing it, even when the text matches no country yet. */
    touchCountry: () => setTouched(true),
    /** Back to the school on file, as an edit opens again. */
    reset: () => {
      setAnswer(start())
      setPickedFor(null)
      setTouched(false)
    },
    check: (words: Partial<SchoolProblems> = {}): SchoolCheck => {
      const problems = { ...SCHOOL_PROBLEMS, ...words }
      const name = cleanName(answer.name)
      // The record's rule: two letters or more.
      if (name.length < 2) return { ok: false, problem: problems.name }
      if (!answer.type) return { ok: false, problem: problems.type }
      if (!answer.region) return { ok: false, problem: problems.region }
      const need = countryNeed({ saved, name, region: answer.region, country: answer.country, pickedFor, touched })
      if (need === "missing") return { ok: false, problem: problems.country }
      if (need === "again") return { ok: false, problem: problems.countryAgain }
      return {
        ok: true,
        name,
        savedName: saved && sameSchoolName(name, saved.name) ? saved.name : name,
        type: answer.type,
        region: answer.region,
        country: out && answer.country ? answer.country : null,
        sendCountry: out && !!answer.country && (schoolChanged(saved, name, answer.region) || touched),
      }
    },
  }
}

export type SchoolFieldsState = ReturnType<typeof useSchoolFields>

export type SchoolFieldsProps = {
  school: SchoolFieldsState
  /** The boxes' ids start with it: `-name`, `-type`, `-region`, `-country`. */
  id: string
  /** The regions to choose from; Outside Tanzania comes first. */
  regions: readonly string[]
  /**
   * Check in's one question at a time: 52px boxes; Private or Public opens
   * once the name has two letters, the region once it is chosen.
   */
  guided?: boolean
  /** The error line the boxes point to (aria-describedby). */
  errorId?: string
  /** A problem is showing: the box it is about turns red (guided). */
  invalid?: boolean
  /** Above the country box, guided. */
  countryNote?: ReactNode
  /** Any change, so the form can clear its problem. */
  onChange?: () => void
  /** Private or Public was chosen. */
  onType?: () => void
  /** The region changed: typed, moved to with the keys, or picked. */
  onRegion?: (region: string, how: "type" | "key" | "pick") => void
}

/** The previous school's fields, from `useSchoolFields`. The form around them owns the error line and the buttons. */
export function SchoolFields({ school, id, regions, guided = false, errorId, invalid = false, countryNote, onChange, onType, onRegion }: SchoolFieldsProps) {
  const options = useMemo(() => regionOptions(regions), [regions])
  const named = cleanName(school.name).length > 1

  const nameBox = guided ? (
    <CapitalsBox
      id={`${id}-name`}
      placeholder="School name"
      aria-label="School name"
      value={school.name}
      invalid={invalid && !named}
      aria-describedby={errorId}
      onValueChange={(value) => {
        school.setName(value)
        onChange?.()
      }}
    />
  ) : (
    <Field
      id={`${id}-name`}
      size="compact"
      caps
      placeholder="School name"
      aria-label="School name"
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      maxLength={120}
      value={school.name}
      aria-describedby={errorId}
      onChange={(event) => {
        school.setName(event.target.value)
        onChange?.()
      }}
    />
  )

  const typeTiles = (
    <ChoiceTiles
      name={`${id}-type`}
      layout="two"
      legend={guided ? <Hint>Is it a private or a public school?</Hint> : <FieldLegend look="quiet">Is it a private or a public school?</FieldLegend>}
      options={[
        { value: "private", label: "Private" },
        { value: "public", label: "Public" },
      ]}
      value={school.type}
      onChange={(value) => {
        school.setType(value as SchoolType)
        onChange?.()
        onType?.()
      }}
    />
  )

  const regionBox = (
    <TypeAheadField
      id={`${id}-region`}
      compact={!guided}
      options={options}
      pinned={OUTSIDE_TANZANIA}
      value={school.region}
      invalid={invalid && !school.region}
      aria-describedby={errorId}
      lead={() => <Icon name="pin" size={16} />}
      labels={REGION_LABELS}
      onValueChange={(value, how) => {
        school.setRegion(value)
        onChange?.()
        onRegion?.(value, how)
      }}
    />
  )

  // The list's search box sends its typing here too, through the portal: only the country box counts.
  const countryBox = (
    <div
      className="kit-school-country"
      data-guided={guided ? "" : undefined}
      onInput={(event) => {
        if (event.target instanceof HTMLElement && event.target.id === `${id}-country`) school.touchCountry()
      }}
    >
      <TypeAheadField
        id={`${id}-country`}
        compact={!guided}
        options={school.countryOptions}
        pinned={school.saved?.country ?? undefined}
        value={school.country}
        invalid={invalid && school.out}
        aria-describedby={errorId}
        flags
        labels={COUNTRY_LABELS}
        onValueChange={(value) => {
          school.setCountry(value)
          onChange?.()
        }}
      />
    </div>
  )

  if (!guided)
    return (
      <>
        {nameBox}
        {typeTiles}
        {regionBox}
        <Reveal open={school.out}>{countryBox}</Reveal>
      </>
    )
  return (
    <>
      {nameBox}
      <GuidedReveal open={named}>{typeTiles}</GuidedReveal>
      <GuidedReveal open={!!school.type}>
        {regionBox}
        <GuidedReveal open={school.out}>
          {countryNote}
          {countryBox}
        </GuidedReveal>
      </GuidedReveal>
    </>
  )
}
