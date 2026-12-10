import type { FormHTMLAttributes, HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

/**
 * A form's or a sheet's fields, one under another, 12px apart (#508 step 2:
 * "fields in a form or sheet keep 12px"). `as="form"` makes the stack the form
 * itself. `narrow` keeps it at most 36rem wide on a card, and a sheet's width
 * inside a sheet, as the applicant record's forms.
 */
export function FieldStack({
  as: Tag = "div",
  narrow,
  className,
  ...props
}: FormHTMLAttributes<HTMLFormElement> & { as?: "div" | "form"; narrow?: boolean }) {
  return <Tag {...(props as FormHTMLAttributes<HTMLElement>)} data-narrow={narrow ? "" : undefined} className={cn("kit-fieldstack", className)} />
}

/**
 * Short lines that read as one block, 2px apart: a file's name over its
 * summary chips and a quiet line (Import applicants' review).
 */
export function TextLines({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cn("kit-textlines", className)} />
}
