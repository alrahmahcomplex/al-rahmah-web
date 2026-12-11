import type { HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

// The white card of a public form page, the Admission form and every Discount
// code page (#508, owner 2026-12-10: one card for both): 32px corners on
// phones, 26px under 330px wide, 40px from 640px, and the indigo lift.
const PUBLIC_CARD =
  "rounded-[32px] bg-gf-paper px-5 py-6 shadow-(--gf-lift) max-[330px]:rounded-[26px] max-[330px]:px-3 sm:rounded-[40px] sm:px-7 sm:py-8"

/**
 * The public form's card. A `section` unless `as="div"`. `stack` spaces its
 * parts as the sign-in card does (kit-signstack): 20px apart, a QuietLink 4px
 * under the part above, a CardPart at the foot 16px under. For a card of
 * steps outside a guided stack: the Discount code's self-confirm and Set
 * password. A part placed straight in it must render nothing while hidden.
 * A text link on its own line, straight in it or in one of its FieldStacks,
 * sits centred, as in the sign-in card. `centred` (with `stack`) centres the
 * card's words too; a `FieldStack start` in it reads from the left (the
 * self-confirm's password form).
 */
export function PublicCard({
  as: Tag = "section",
  stack,
  centred,
  className,
  children,
  ...props
}: { as?: "section" | "div"; stack?: boolean; centred?: boolean; className?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLElement>, "children" | "className">) {
  return (
    <Tag className={cn(PUBLIC_CARD, stack && "flex flex-col kit-signstack", className)} data-centred={centred ? "" : undefined} {...props}>
      {children}
    </Tag>
  )
}
