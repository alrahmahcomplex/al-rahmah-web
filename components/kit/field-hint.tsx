import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

type TextProps = HTMLAttributes<HTMLElement> & { as?: "p" | "span" }

/**
 * The quiet line under a field or a choice that says what it does or what
 * to type: 12.5px Slate Quiet at 1.4, no margin. On a tinted box it takes
 * the box's `--kit-quiet`. Give the field `aria-describedby` its id.
 */
export function FieldHint({
  as: Tag = "p",
  inset,
  tone,
  className,
  ...props
}: TextProps & {
  /** Under a left-aligned box, such as a code box: 20px in, in line with the box's words. */
  inset?: boolean
  /** `ink` for what was found (the agent a code names), `bad` for a refusal. */
  tone?: "ink" | "bad"
}) {
  return <Tag className={cn("kit-hint", className)} data-inset={inset ? "" : undefined} data-tone={tone} {...props} />
}

/**
 * The name over a group of choices, as the `legend` of `ChoiceTiles`: 13px
 * Geist 600 Ink. `look="quiet"` asks it in quiet words, 14px Slate Quiet (the
 * Family page's sheets, the applicant record's previous school);
 * `look="question"` is the sheet's own question, Exo 800 italic 17px Indigo
 * (Seats' stream sheets). `as="label"` with `htmlFor` names one field above
 * it (Delete records' Reason and typed name).
 */
type LegendProps = HTMLAttributes<HTMLElement> & { as?: "p" | "span" | "label"; htmlFor?: string; look?: "quiet" | "question" }

export function FieldLegend({ as: Tag = "span", look, className, ...props }: LegendProps) {
  const lookClass = look === "quiet" ? "kit-quiet" : look === "question" ? "kit-legend-q" : "kit-legend"
  return <Tag className={cn(lookClass, className)} {...props} />
}
