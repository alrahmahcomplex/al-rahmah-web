import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * One key figure in a card or a sheet (DESIGN.md, Figures): the `label` above
 * in 13px Quiet, the `value` at 22px 600 with a tag or a word `after` it, then
 * the lines under it in 13px Quiet. Text styles inside those lines keep the
 * lines' size, so a Quiet "Marketing Agent: " reads as part of the line.
 */
export function KeyFigure({
  label,
  value,
  after,
  children,
  className,
}: {
  label: ReactNode
  value: ReactNode
  after?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("kit-fig", className)}>
      <span className="kit-fig-l">{label}</span>
      <span className="kit-fig-v">
        <b className="kit-num">{value}</b>
        {after}
      </span>
      {children && <div className="kit-fig-c">{children}</div>}
    </div>
  )
}

/**
 * A value that changed (DESIGN.md, Figures): the old value and the arrow in
 * Slate Quiet, the new value 600 Ink. A screen reader hears "`was` changed to
 * `now`"; `said` replaces "changed to" where another word fits, such as
 * "saved as", and an empty `said` says nothing between them.
 *
 * `strike` is a price that went down (the Admission form's "Have a code?"
 * price box): the old price struck through, all of it in the words around
 * it, the arrow a space either side. With an empty `said` a screen reader
 * reads the arrow itself.
 */
export function Change({ was, now, said = "changed to", strike }: { was: ReactNode; now: ReactNode; said?: string; strike?: boolean }) {
  const heard = said && <span className="sr-only">{` ${said} `}</span>
  if (strike)
    return (
      <span className="kit-chg" data-strike="">
        <s className="kit-chg-was">{was}</s>{" "}
        {/* With nothing said between the prices, a screen reader reads the arrow, as the price box always did. */}
        <span className="kit-chg-arrow" aria-hidden={heard ? "true" : undefined}>
          →
        </span>
        {heard}{" "}
        <span className="kit-chg-now">{now}</span>
      </span>
    )
  return (
    <span className="kit-chg">
      <span className="kit-chg-was">{was}</span>
      <span className="kit-chg-arrow" aria-hidden="true">
        →
      </span>
      {heard}
      <span className="kit-chg-now">{now}</span>
    </span>
  )
}

export type FieldChange = { field: string; from: string | null; to: string | null }

/**
 * The fields one entry of a log changed, one quiet 12.5px line each, 2px
 * apart: "Name: `Change`", or the field and its value in Ink when it had
 * none before. A null `to` reads "none". `trail` sets the lines after a
 * Mist line on the left, 4px apart and 8px down, as the kit Trail (a
 * record's History). Staff and roles' History and a record's History.
 */
export function ChangeLines({ changes, trail, label, className }: { changes: readonly FieldChange[]; trail?: boolean; label?: string; className?: string }) {
  return (
    <ul aria-label={label} className={cn("kit-chglines", trail && "kit-trail", className)}>
      {changes.map((change) => (
        <li key={`${change.field}-${change.to}`}>
          {change.field}:{" "}
          {change.from !== null ? <Change was={change.from} now={change.to ?? "none"} /> : <span className="kit-chglines-to">{change.to ?? "none"}</span>}
        </li>
      ))}
    </ul>
  )
}
