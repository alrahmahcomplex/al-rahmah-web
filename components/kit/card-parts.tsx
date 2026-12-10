import type { HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * The heading of a part inside a card (DESIGN.md, Cards): Exo 800 italic
 * 15px in indigo, as "Contacts", "Earlier dates" or "Before you save". An h3
 * under the card's h2; `as="h4"` one level deeper, `as="p"` where the outline
 * needs no heading.
 */
export function SubHeading({
  as: Tag = "h3",
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement> & { as?: "h3" | "h4" | "p" }) {
  return <Tag {...props} className={cn("kit-sub", className)} />
}

/**
 * A later part of a card, below a Lavender Mist line (DESIGN.md, Cards): the
 * line, 14px down to the part, its children 12px apart. `end` sets its
 * children in a row at the right, as a lone Delete under the Family page's
 * student card. `bare` is the same part with no line above it, where it
 * opens the card or follows nothing (a record's Earlier requests with no
 * waiting one above, Earlier interviews). `foot` closes a public card under
 * its form: 16px under it, its words centred (the Discount code sign-up's
 * "Already set a password? Sign in", drawn as the sign-in card's Sign up foot).
 */
export function CardPart({
  as: Tag = "div",
  end,
  bare,
  foot,
  className,
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "div" | "section"; end?: boolean; bare?: boolean; foot?: boolean }) {
  return <Tag {...props} className={cn("kit-part", className)} data-end={end ? "" : undefined} data-bare={bare ? "" : undefined} data-foot={foot ? "" : undefined} />
}

/**
 * A ruled list of dated entries (DESIGN.md, Lists): 14px, 11px above and
 * below each entry, a Mist line between them. An entry's lines go in
 * `TextLines`, 2px apart; the date goes on a line of its own in `EntryMeta`.
 */
export function EntryList({
  ordered,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLUListElement> & { ordered?: boolean; children: ReactNode }) {
  const Tag = ordered ? "ol" : "ul"
  return (
    <Tag {...props} className={cn("kit-entries", className)}>
      {children}
    </Tag>
  )
}

/** An entry's date or time, on its own 12.5px Slate Quiet line. */
export function EntryMeta({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p {...props} className={cn("kit-entry-meta", className)} />
}
