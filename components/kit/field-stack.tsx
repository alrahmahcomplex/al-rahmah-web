import type { FormHTMLAttributes, HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

type DivOrForm = ({ as: "form" } & FormHTMLAttributes<HTMLFormElement>) | ({ as?: "div" } & HTMLAttributes<HTMLDivElement>)

function divOrForm({ as, ...props }: DivOrForm, look: { className: string; "data-narrow"?: string; "data-start"?: string }) {
  if (as === "form") return <form {...(props as FormHTMLAttributes<HTMLFormElement>)} {...look} />
  return <div {...(props as HTMLAttributes<HTMLDivElement>)} {...look} />
}

type FieldStackProps = { narrow?: boolean; start?: boolean } & DivOrForm

/**
 * A form's or a sheet's fields, one under another, 12px apart (#508 step 2:
 * "fields in a form or sheet keep 12px"). `as="form"` makes the stack the form
 * itself. `narrow` keeps it at most 36rem wide on a card, and a sheet's width
 * inside a sheet, as the applicant record's forms. `start` reads from the
 * left inside a centred card (`PublicCard centred`): the self-confirm's
 * password form and its Didn't get the SMS? lines.
 */
export function FieldStack({ narrow, start, className, ...props }: FieldStackProps) {
  return divOrForm(props, { "data-narrow": narrow ? "" : undefined, "data-start": start ? "" : undefined, className: cn("kit-fieldstack", className) })
}

/**
 * One field and the lines under it, 6px apart: its hint, its error, the
 * status line its save shows. `as="form"` when the field is the whole form
 * (the sibling proof note). In a FieldStack the groups sit 12px apart.
 */
export function FieldGroup({ className, ...props }: DivOrForm) {
  return divOrForm(props, { className: cn("kit-fieldgroup", className) })
}

/**
 * Short lines that read as one block, 2px apart: a file's name over its
 * summary chips and a quiet line (Import applicants' review), or a dated
 * entry's lines in an EntryList (`as="li"`: the record's follow-ups,
 * discount and reopening requests, and Recent activity).
 */
export function TextLines({ as: Tag = "div", className, ...props }: HTMLAttributes<HTMLElement> & { as?: "div" | "li" }) {
  return <Tag {...props} className={cn("kit-textlines", className)} />
}
