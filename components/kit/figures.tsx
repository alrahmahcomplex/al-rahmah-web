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
 * "saved as".
 */
export function Change({ was, now, said = "changed to" }: { was: ReactNode; now: ReactNode; said?: string }) {
  return (
    <span className="kit-chg">
      <span className="kit-chg-was">{was}</span>
      <span className="kit-chg-arrow" aria-hidden="true">
        →
      </span>
      <span className="sr-only">{` ${said} `}</span>
      <span className="kit-chg-now">{now}</span>
    </span>
  )
}
