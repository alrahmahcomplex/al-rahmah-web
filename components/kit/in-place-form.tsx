import type { FormHTMLAttributes, HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * A form that opens in place on a record's card (Record visit, Edit fee,
 * Father's full name): under a dashed line, 14px below it, its parts 14px
 * apart, at most 36rem wide, and Save and Cancel left in a ButtonRow. In a
 * sheet it takes the sheet's width. `as="section"` for a step that isn't a
 * form of its own, such as Review payment. InlineEditor stays the centred
 * confirm inside a sheet.
 */
type InPlaceFormProps = ({ as?: "form" } & FormHTMLAttributes<HTMLFormElement>) | ({ as: "section" } & HTMLAttributes<HTMLElement>)

export function InPlaceForm({ as, className, ...props }: InPlaceFormProps) {
  if (as === "section") return <section className={cn("kit-inplace", className)} {...(props as HTMLAttributes<HTMLElement>)} />
  return <form className={cn("kit-inplace", className)} {...(props as FormHTMLAttributes<HTMLFormElement>)} />
}
