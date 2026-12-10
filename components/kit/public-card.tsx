import type { HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

// The white card of a public form page, the Admission form and every Discount
// code page (#508, owner 2026-12-10: one card for both): 32px corners on
// phones, 26px under 330px wide, 40px from 640px, and the indigo lift.
const PUBLIC_CARD =
  "rounded-[32px] bg-white px-5 py-6 shadow-[0_30px_80px_-15px_rgb(9_0_187/0.25)] max-[330px]:rounded-[26px] max-[330px]:px-3 sm:rounded-[40px] sm:px-7 sm:py-8"

/** The public form's card. A `section` unless `as="div"`. */
export function PublicCard({
  as: Tag = "section",
  className,
  children,
  ...props
}: { as?: "section" | "div"; className?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLElement>, "children" | "className">) {
  return (
    <Tag className={cn(PUBLIC_CARD, className)} {...props}>
      {children}
    </Tag>
  )
}
