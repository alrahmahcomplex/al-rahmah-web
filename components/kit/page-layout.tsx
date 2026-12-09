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

export type ButtonRowProps = HTMLAttributes<HTMLDivElement> & {
  /** Centred, only under a centred form (the applicant record's father's name, previous school and fee forms). */
  centre?: boolean
  /** A row with text links in it: 14px across, 6px between wrapped lines. */
  links?: boolean
}

/**
 * Buttons side by side, 8px apart, wrapping (step 3 prototype, Rows of
 * buttons). Left-aligned unless `centre`. A card head's own buttons are
 * CardHead's `actions`, 6px apart.
 */
export function ButtonRow({ centre, links, className, ...props }: ButtonRowProps) {
  return (
    <div
      data-centre={centre ? "" : undefined}
      data-links={links ? "" : undefined}
      className={cn("kit-btnrow", className)}
      {...props}
    />
  )
}
