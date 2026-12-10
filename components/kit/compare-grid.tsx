import type { HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

export type CompareRow = {
  /** The row's name, such as Name or Email. */
  label: ReactNode
  /** What the person typed. */
  left: ReactNode
  /** What is on record; `null` shows the grid's `none` word. */
  right: ReactNode | null
  /** The two differ: the typed value turns Sunrise Deep. */
  differs?: boolean
}

/**
 * What someone typed beside what is on record (#508 gap 2), in 13.5px: the
 * row names in Slate Quiet in a 74px column, then two columns of 600 values
 * under 12px quiet heads, wrapping anywhere. A typed value that differs is
 * Sunrise Deep. Used on one screen: an email claim in a Marketing Agent's
 * sheet.
 */
export function CompareGrid({ heads, rows, none = "None" }: { heads: readonly [ReactNode, ReactNode]; rows: readonly CompareRow[]; none?: ReactNode }) {
  return (
    <dl className="kit-cmp">
      <div className="contents">
        <dt />
        <dd className="kit-cmp-h">{heads[0]}</dd>
        <dd className="kit-cmp-h">{heads[1]}</dd>
      </div>
      {rows.map((row, i) => (
        <div key={i} className="contents">
          <dt>{row.label}</dt>
          <dd data-diff={row.differs ? "" : undefined}>{row.left}</dd>
          <dd>{row.right ?? <span className="kit-cmp-none">{none}</span>}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * One attempt among several, its parts 10px apart: the next attempt starts
 * 12px under a dashed Indigo Line (#508 gap 2). Used on one screen: an email
 * claim's attempts in a Marketing Agent's sheet.
 */
export function Attempt({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cn("kit-attempt", className)} />
}
