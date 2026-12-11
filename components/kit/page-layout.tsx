import type { HTMLAttributes, ReactNode, Ref } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

export type ColumnsProps = HTMLAttributes<HTMLDivElement> & {
  /** A fixed 300px side column for small cards (Home), in place of 0.9 of the width. */
  fixedSide?: boolean
  /** Both columns as tall as the taller one, as Home's chart beside its stat cards; otherwise each column is as tall as its own cards. */
  stretch?: boolean
  /**
   * `page`: one column under 820px of the page's own width (its nearest
   * container, Home's), not under a 1000px window, so an open sidebar never
   * squeezes the row (Home's check-in bar beside Register students). It needs
   * an inline-size container around it (Home's `.hm`); without one the row
   * never falls to one column.
   */
  collapse?: "page"
  /**
   * A list rail on the left beside what it picks, 272px and 16px apart, both
   * as tall as the row (Staff and roles' role rail). Under 768px the rail is a
   * strip above, the rest taking the height left. Used on one screen.
   */
  rail?: boolean
}

/**
 * A main column and a side column, 18px apart (step 3 prototype, Page
 * layout). The main column comes first. One column under 1000px of the
 * window, or when only one column has anything in it.
 */
export function Columns({ fixedSide, stretch, collapse, rail, className, ...props }: ColumnsProps) {
  return (
    <div
      data-side={fixedSide ? "fixed" : undefined}
      data-stretch={stretch ? "" : undefined}
      data-collapse={collapse}
      data-rail={rail ? "" : undefined}
      className={cn("kit-cols", className)}
      {...props}
    />
  )
}

/**
 * A sub-page reached from another page: its Back pill or Round Back, its
 * header, then its body, one under another with the spacing each part brings
 * and no gap of its own (Register students, Check in the family, Family).
 */
export function SubPage({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("kit-subpage", className)} {...props} />
}

/**
 * A page's cards, one under another, 18px apart (step 3 prototype, Page
 * layout). Fields inside a form or a sheet keep their own 12px; this is for
 * the cards of a page.
 */
export function PageStack({ as: Tag = "div", className, ...props }: HTMLAttributes<HTMLElement> & { as?: "div" | "section"; ref?: Ref<HTMLDivElement> }) {
  return <Tag className={cn("kit-pagestack", className)} {...props} />
}

/**
 * A part with a small button at its right, top-aligned, 8px apart (the Rows
 * of buttons gap); the part takes the rest of the width. Used on one screen:
 * the applicant record's prior sibling, its Switch with Edit beside it.
 */
export function Beside({ action, className, children, ...props }: HTMLAttributes<HTMLDivElement> & { action?: ReactNode }) {
  return (
    <div className={cn("kit-beside", className)} {...props}>
      <div className="kit-beside-main">{children}</div>
      {action}
    </div>
  )
}

export type ButtonRowProps = HTMLAttributes<HTMLDivElement> & {
  /** Centred, only under a centred part. A form in place keeps its row on the left (`InPlaceForm`). */
  centre?: boolean
  /** A row with text links in it: 14px across, 6px between wrapped lines. */
  links?: boolean
  /** One under another, left-aligned, 8px apart: a button with its error line under it (a re-application's Not this child). */
  stack?: boolean
  /** Two buttons sharing the row half and half, 10px apart, as tall as the taller; one alone takes the whole row (Register students' finish, the class-move question). */
  halves?: boolean
  /** Two wide buttons one under another, each across the row, 12px apart: Clear the form's Yes and No, the first-visit language card's two picks. */
  wide?: boolean
}

/**
 * Buttons side by side, 8px apart, wrapping (step 3 prototype, Rows of
 * buttons). Left-aligned unless `centre`. A card head's own buttons are
 * CardHead's `actions`, 6px apart.
 */
export function ButtonRow({ centre, links, stack, halves, wide, className, ...props }: ButtonRowProps) {
  return (
    <div
      data-centre={centre ? "" : undefined}
      data-links={links ? "" : undefined}
      data-stack={stack ? "" : undefined}
      data-halves={halves ? "" : undefined}
      data-wide={wide ? "" : undefined}
      className={cn("kit-btnrow", className)}
      {...props}
    />
  )
}

/**
 * A line with its action at the end: the line on the left, the action at the
 * right, 16px apart, the action wrapping under the line, 10px down, when
 * there is no room. Used on one screen: Seats' year line with Bring up streams.
 */
export function ActionLine({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("kit-actline", className)} {...props} />
}

/**
 * A button with a short line beside it, 12px apart, the line wrapping under
 * the button when there is no room: Fee schedule's Edit with its saved line
 * (`ReadWithEdit`), Staff and roles' Send invite with what happens next.
 */
export function ButtonLine({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("kit-btnline", className)} {...props} />
}
