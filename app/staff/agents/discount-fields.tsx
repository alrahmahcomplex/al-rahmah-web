"use client"

import type { ReactNode } from "react"

import { Change, ChoiceTiles, CompactItem, CompactList, Disclosure, Field, FieldError, FieldHint, KeyValueList, LoadingLine, Note as KitNote, Tag, type TagTone, useLatestAnswer } from "@/components/kit"
import { tzs } from "@/lib/format"

import type { ImpactAnswer } from "./discount-actions"
import { DISCOUNT_REASON_MAX, familyNotice, impactSummary, IMPACT_LOST, NO_IMPACT, PAID_KEEP } from "./discount-outcome"
import type { ImpactState } from "./fee-impact"
import "./agents.css"

// The pieces the discount sheets share: the TZS amount field, the state
// chip, the soft note, and the fee-impact disclosure.

export type ChipTone = "good" | "warn" | "bad" | "plain"

const TAG_TONES: Record<ChipTone, TagTone> = { good: "ok", warn: "wait", bad: "bad", plain: "line" }

export function DiscountChip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return <Tag tone={TAG_TONES[tone]}>{children}</Tag>
}

export function Note({ tone = "plain", children }: { tone?: "plain" | "good" | "warn"; children: ReactNode }) {
  return <KitNote tone={tone === "good" ? "good" : tone === "warn" ? "wait" : "info"}>{children}</KitNote>
}

// "Only a role with … can change this."
export function LockedNote({ children }: { children: ReactNode }) {
  return <KitNote>{children}</KitNote>
}

// Whole TZS, with the currency set inside the field. `label` is the box's
// name for a screen reader; the grey words inside it say "Amount off".
export function MoneyField({
  id,
  label,
  value,
  onChange,
  help,
  error,
  disabled,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  help?: string | null
  error?: string | null
  disabled?: boolean
}) {
  const described = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined
  return (
    <div className="ag-field">
      <Field
        id={id}
        placeholder="Amount off"
        aria-label={label}
        size="compact"
        alignStart
        unit="TZS"
        type="number"
        inputMode="numeric"
        min={0}
        max={50000}
        step={500}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        invalid={Boolean(error)}
        aria-describedby={described}
      />
      {help && (
        <FieldHint id={`${id}-help`}>
          {help}
        </FieldHint>
      )}
      <FieldError id={`${id}-error`} message={error ?? undefined} alignStart />
    </div>
  )
}

const LOOKUP_DELAY_MS = 300

// The families a change would move, read again once typing pauses. A
// slower answer to an earlier amount never replaces the latest. Null `load`
// reads nothing (no change yet); `key` names what is being asked.
export function useImpact(key: string | null, load: () => Promise<ImpactAnswer>): ImpactState | null {
  const state = useLatestAnswer<ImpactState>(key ?? "", key !== null, load, { status: "refused", message: IMPACT_LOST }, LOOKUP_DELAY_MS)
  if (key === null) return null
  return state ?? { status: "loading" }
}

// What the change does to interview fees not yet Paid: the count, then the
// families and the Swahili line to read to them.
export function DiscountImpact({ impact }: { impact: ImpactState | null }) {
  if (!impact) return null
  if (impact.status === "loading") {
    return (
      <LoadingLine>Finding the families this changes…</LoadingLine>
    )
  }
  if (impact.status === "refused") {
    return (
      <KitNote tone="bad" role="alert">
        {impact.message}
      </KitNote>
    )
  }
  const families = impact.families
  if (families.length === 0) return <Note>{NO_IMPACT}</Note>
  return (
    <Disclosure variant="boxed" label={impactSummary(families.length)}>
      <div className="ag-fold">
        <CompactList label="Families not yet Paid">
          {families.map((family) => (
            <CompactItem
              key={family.leadId}
              title={
                <span className="ag-strong">
                  {family.studentName}, {family.className}
                </span>
              }
              caption={
                <>
                  {family.contactName} ·{" "}
                  <a href={`tel:${family.contactPhone}`} className="ag-tel">
                    {family.contactPhone}
                  </a>{" "}
                  · <Change was={tzs(family.feeNow)} now={tzs(family.feeAfter)} />
                </>
              }
            />
          ))}
        </CompactList>
        <p className="ag-p">{PAID_KEEP}</p>
        <p className="ag-p">
          Tell each family:{" "}
          <span lang="sw" className="ag-strong">
            “{familyNotice(families)}”
          </span>
        </p>
      </div>
    </Disclosure>
  )
}

// The reason a change needs, kept with its history. `help` is a line under
// the box, such as an example.
export function ReasonField({
  id,
  value,
  onChange,
  error,
  help,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  error?: string | null
  help?: string
}) {
  const described = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined
  return (
    <div className="ag-field">
      <Field
        id={id}
        size="compact"
        alignStart
        value={value}
        maxLength={DISCOUNT_REASON_MAX}
        placeholder="Reason"
        aria-label="Reason"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        invalid={Boolean(error)}
        aria-describedby={described}
      />
      {help && (
        <FieldHint id={`${id}-help`}>
          {help}
        </FieldHint>
      )}
      <FieldError id={`${id}-error`} message={error ?? undefined} alignStart />
    </div>
  )
}

// "Standard" or "Own amount", each with its line, as the kit's choice rows.
export function DiscountKindChoice({
  name,
  legend,
  value,
  onChange,
  options,
  children,
}: {
  name: string
  legend: ReactNode
  value: string
  onChange: (value: string) => void
  options: { value: string; title: ReactNode; line: ReactNode }[]
  // Inside the group, after the choices: the amount for "Own amount".
  children?: ReactNode
}) {
  return (
    <ChoiceTiles
      name={name}
      legend={legend}
      value={value}
      onChange={onChange}
      layout="rows"
      options={options.map((option) => ({ value: option.value, label: option.title, description: option.line }))}
    >
      {children}
    </ChoiceTiles>
  )
}

// Name: value pairs in a read-only sheet.
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <KeyValueList items={rows.map(([key, value]) => ({ key, value }))} />
}
