import type { ReactNode } from "react"

import type { InterviewResult } from "@/lib/services/interviews"
import type { LeadClosure, LeadStatus } from "@/lib/services/leads"
import { cn } from "@/lib/utils"

import "./agents-parts.css"
import "./kit.css"

/**
 * `wait`, `ok` and `bad` tags share the lifecycle tints; `line` is a time, a search term or any other tag on a lead.
 * `boys` and `girls` are who a stream takes (#449); a Mixed stream is `line`.
 */
export type TagTone = "wait" | "ok" | "bad" | "line" | "taken" | "boys" | "girls"

const STATUS_TONE = {
  Applied: undefined,
  Visited: "visited",
  Interviewed: "interviewed",
  Enrolled: "ok",
  Declined: "bad",
  Inactive: "inactive",
  Archived: "archived",
} as const satisfies Record<LeadStatus | LeadClosure, string | undefined>

/** A lead's status or closure mark (DESIGN.md, Chips). The one place a status is styled. */
export function StatusChip({ status, className }: { status: LeadStatus | LeadClosure; className?: string }) {
  return (
    <span className={cn("kit-chip", className)} data-tone={STATUS_TONE[status]} data-slot="status-chip">
      {status}
    </span>
  )
}

/** A 24px tag: Waiting, Paid, Overdue, a time. The lifecycle tints mean only lifecycle, so other tags on a lead use `line`. */
export function Tag({ tone, className, children }: { tone?: TagTone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("kit-chip", className)} data-tone={tone}>
      {children}
    </span>
  )
}

/** An interview result's tag tone: Passed green, Conditional orange, Failed red. */
export const RESULT_TONE = { Passed: "ok", Conditional: "wait", Failed: "bad" } as const satisfies Record<InterviewResult, TagTone>

/** An interview result as a tag, the same on the Interviews list, the applicant's record and the top bar search (prototype v7). */
export function ResultTag({ result, className }: { result: InterviewResult; className?: string }) {
  return (
    <Tag tone={RESULT_TONE[result]} className={className}>
      {result}
    </Tag>
  )
}

/** A status as a coloured word inside a caption line, not a chip: indigo, green when `good`, red when `bad`. */
export function StatusWord({ tone, children }: { tone?: "good" | "bad"; children: ReactNode }) {
  return (
    <span className="kit-statword" data-tone={tone}>
      {children}
    </span>
  )
}

/** A tiny orange pill after a link's name that marks something new ("New"). */
export function NewBadge({ children }: { children: ReactNode }) {
  return <em className="kit-newbadge">{children}</em>
}
