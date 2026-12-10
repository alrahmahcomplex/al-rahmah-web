"use client"

import { useId, useState, useTransition } from "react"

import { Button, ButtonRow, DateField, Field, FieldGroup, FieldHint, FieldStack, FieldTable, NamedField, Note, PageStack, ReadWithEdit, Section } from "@/components/kit"
import { orLost, SAVE_LOST } from "@/lib/save"
import { BAND_NAMES, FEE_BANDS, type FeeAmounts, type FeeBand, type FeeField } from "@/lib/services/fees"

import { saveSchedule } from "./actions"
import type { SaveScheduleOutcome } from "./outcome"
import { INSTALMENTS } from "./format"

type Refused = Extract<SaveScheduleOutcome, { status: "refused" }>

const LOST_REQUEST: Refused = {
  status: "refused",
  field: null,
  message: SAVE_LOST,
}

// The form's values, as typed.
type Draft = {
  bands: Record<FeeBand, { day: string; boarding: string }>
  split: { first: string; second: string; third: string }
  dueDates: { first: string; second: string; third: string }
  minimumDeposit: string
  preFormOne: { day: string; boarding: string }
}

function draftOf(amounts: FeeAmounts | null): Draft {
  const text = (value: number | undefined) => (value === undefined ? "" : String(value))
  return {
    bands: Object.fromEntries(
      FEE_BANDS.map((band) => [band, { day: text(amounts?.bands[band].day), boarding: text(amounts?.bands[band].boarding) }]),
    ) as Draft["bands"],
    split: {
      first: text(amounts?.split.first ?? 40),
      second: text(amounts?.split.second ?? 40),
      third: text(amounts?.split.third ?? 20),
    },
    dueDates: amounts?.dueDates ?? { first: "", second: "", third: "" },
    minimumDeposit: text(amounts?.minimumDeposit),
    preFormOne: { day: text(amounts?.preFormOne.day), boarding: text(amounts?.preFormOne.boarding) },
  }
}

// Spaces and thousands separators are allowed while typing. Anything that is
// not a whole number becomes NaN, which the database refuses by name.
function wholeNumber(typed: string): number {
  const digits = typed.replace(/[\s,]/g, "")
  return /^-?\d+(\.\d+)?$/.test(digits) ? Number(digits) : Number.NaN
}

function amountsOf(draft: Draft): FeeAmounts {
  return {
    bands: Object.fromEntries(
      FEE_BANDS.map((band) => [
        band,
        { day: wholeNumber(draft.bands[band].day), boarding: wholeNumber(draft.bands[band].boarding) },
      ]),
    ) as FeeAmounts["bands"],
    split: {
      first: wholeNumber(draft.split.first),
      second: wholeNumber(draft.split.second),
      third: wholeNumber(draft.split.third),
    },
    dueDates: { ...draft.dueDates },
    minimumDeposit: wholeNumber(draft.minimumDeposit),
    preFormOne: { day: wholeNumber(draft.preFormOne.day), boarding: wholeNumber(draft.preFormOne.boarding) },
  }
}

// A year's schedule for someone who may change it: the read-only tables with
// Edit amounts, or the form. A year with no schedule opens on the form.
export function ScheduleEditor({
  year,
  amounts,
  children,
}: {
  year: number
  amounts: FeeAmounts | null
  children?: React.ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  // The form stays until the refresh brings the new schedule in, so the
  // tables never show empty in between.
  if (amounts === null) {
    return (
      <PageStack>
        <p className="kit-text">No fee schedule for {year} yet. Enter every amount below to create it.</p>
        <ScheduleForm
          year={year}
          amounts={null}
          onSaved={() => setSaved(`The ${year} Fee schedule is saved.`)}
          onCancel={null}
        />
      </PageStack>
    )
  }
  if (editing) {
    return (
      <ScheduleForm
        year={year}
        amounts={amounts}
        onSaved={() => {
          setEditing(false)
          setSaved("Fee amounts saved.")
        }}
        onCancel={() => setEditing(false)}
      />
    )
  }

  return (
    <ReadWithEdit
      editLabel="Edit amounts"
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

function ScheduleForm({
  year,
  amounts,
  onSaved,
  onCancel,
}: {
  year: number
  amounts: FeeAmounts | null
  onSaved: () => void
  onCancel: (() => void) | null
}) {
  const [draft, setDraft] = useState(() => draftOf(amounts))
  const [refusal, setRefusal] = useState<Refused | null>(null)
  const [pending, startTransition] = useTransition()
  const depositId = useId()
  // The share boxes' "%" is not read out; the hint under them says it.
  const shareHintId = useId()
  const invalid = (...fields: FeeField[]) => (refusal?.field && fields.includes(refusal.field)) || undefined
  const shares = INSTALMENTS.map(([, key]) => wholeNumber(draft.split[key]))
  const shareTotal = shares.every(Number.isFinite) ? shares.reduce((a, b) => a + b, 0) : null

  function save() {
    setRefusal(null)
    startTransition(async () => {
      const outcome: SaveScheduleOutcome = await orLost(() => saveSchedule(year, amountsOf(draft)), LOST_REQUEST)
      if (outcome.status === "saved") onSaved()
      else setRefusal(outcome)
    })
  }

  return (
    <FieldStack
      as="form"
      narrow
      aria-label={`Fee schedule ${year}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      {/* Block siblings, so each group has the kit Section's 14px either side of its line. */}
      <div>
        <Section legend title="Annual school fees, in TZS">
          <FieldTable
            label="Annual school fees, in TZS"
            columns={DAY_AND_BOARDING}
            rows={FEE_BANDS.map((band) => BAND_NAMES[band])}
            cell={({ row, column, labelledBy }) => {
              const band = FEE_BANDS[row]
              const key = column === 0 ? "day" : "boarding"
              return (
                <AmountField
                  labelledBy={labelledBy}
                  value={draft.bands[band][key]}
                  invalid={invalid(`${band}.${key === "day" ? "day_fee" : "boarding_fee"}`)}
                  onChange={(amount) => setDraft({ ...draft, bands: { ...draft.bands, [band]: { ...draft.bands[band], [key]: amount } } })}
                />
              )
            }}
          />
        </Section>

        <Section legend title="Instalments">
          <FieldGroup>
            <FieldTable
              label="Instalments"
              shortNames
              columns={SHARE_AND_DUE}
              rows={INSTALMENTS.map(([label]) => label)}
              cell={({ row, column, labelledBy }) => {
                const key = INSTALMENTS[row][1]
                return column === 0 ? (
                  <AmountField
                    labelledBy={labelledBy}
                    describedBy={shareHintId}
                    unit="%"
                    value={draft.split[key]}
                    invalid={invalid(`${key}_share`, "split")}
                    onChange={(share) => setDraft({ ...draft, split: { ...draft.split, [key]: share } })}
                  />
                ) : (
                  <DateField
                    aria-labelledby={labelledBy}
                    value={draft.dueDates[key]}
                    invalid={invalid(`${key}_due`)}
                    onChange={(due) => setDraft({ ...draft, dueDates: { ...draft.dueDates, [key]: due } })}
                  />
                )
              }}
            />
            <FieldHint id={shareHintId} aria-live="polite">
              The three shares must add up to 100%.{shareTotal !== null && ` Now: ${shareTotal}%.`}
            </FieldHint>
          </FieldGroup>
        </Section>

        <Section legend title="Deposit and programmes, in TZS">
          <FieldStack>
            <NamedField
              id={depositId}
              name="Deposit"
              icon="fees"
              size="compact"
              aria-label="Minimum Initial deposit"
              inputMode="numeric"
              autoComplete="off"
              value={draft.minimumDeposit}
              onChange={(event) => setDraft({ ...draft, minimumDeposit: event.target.value })}
              invalid={invalid("minimum_deposit")}
            />
            <FieldTable
              label="Pre-Form One programme, in TZS"
              columns={DAY_AND_BOARDING}
              rows={["Pre-Form One"]}
              cell={({ column, labelledBy }) => {
                const key = column === 0 ? "day" : "boarding"
                return (
                  <AmountField
                    labelledBy={labelledBy}
                    value={draft.preFormOne[key]}
                    invalid={invalid(key === "day" ? "pre_form_one_day_fee" : "pre_form_one_boarding_fee")}
                    onChange={(amount) => setDraft({ ...draft, preFormOne: { ...draft.preFormOne, [key]: amount } })}
                  />
                )
              }}
            />
          </FieldStack>
        </Section>
      </div>

      {refusal && (
        <Note tone="bad" role="alert">
          {refusal.message} Nothing was saved.
        </Note>
      )}
      <ButtonRow>
        <Button type="submit" pending={pending}>
          {pending ? "Saving…" : amounts === null ? "Create schedule" : "Save"}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
      </ButtonRow>
    </FieldStack>
  )
}

// No label above a box (owner, 2 Dec 2026): one heading for each column and
// the row's name at its start. Each box is named by its row and its column.
const DAY_AND_BOARDING = [{ heading: "Day" }, { heading: "Boarding" }]
const SHARE_AND_DUE = [{ heading: "Share", narrow: true }, { heading: "Due date" }]

// An amount or a share in a table: whole numbers, right-aligned with tabular
// figures, as the tables show them. A share keeps its "%" at the box's end.
function AmountField({
  labelledBy,
  describedBy,
  unit,
  value,
  invalid,
  onChange,
}: {
  labelledBy: string
  describedBy?: string
  unit?: "%"
  value: string
  invalid: true | undefined
  onChange: (value: string) => void
}) {
  return (
    <Field
      size="compact"
      alignEnd={!unit}
      unit={unit}
      unitAt="end"
      inputMode="numeric"
      autoComplete="off"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      invalid={invalid}
    />
  )
}
