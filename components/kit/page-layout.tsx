import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

export type ColumnsProps = HTMLAttributes<HTMLDivElement> & {
  /** A fixed 300px side column for small cards (Home), in place of 0.9 of the width. */
  fixedSide?: boolean
  /** Both columns as tall as the taller one, as Home's chart beside its stat cards; otherwise each column is as tall as its own cards. */
  stretch?: boolean
}

/**
 * A main column and a side column, 18px apart (step 3 prototype, Page
 * layout). The main column comes first. One column under 1000px of the
 * window, or when only one column has anything in it.
 */
export function Columns({ fixedSide, stretch, className, ...props }: ColumnsProps) {
  return (
    <div
      data-side={fixedSide ? "fixed" : undefined}
      data-stretch={stretch ? "" : undefined}
      className={cn("kit-cols", className)}
      {...props}
    />
  )
}

/**
 * A page's cards, one under another, 18px apart (step 3 prototype, Page
 * layout). Fields inside a form or a sheet keep their own 12px; this is for
 * the cards of a page.
 */
export function PageStack({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("kit-pagestack", className)} {...props} />
}
