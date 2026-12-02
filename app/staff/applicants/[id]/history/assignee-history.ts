import type { LeadHistoryEntry } from "@/lib/services/audit"

// An assignee change in a lead's history, for describe.ts. Assigning is an
// action event: its details carry both names as they were at the time, so the
// summary says it all.

const ACTION = "applicant_assigned"

// Both names are in the summary.
export const ASSIGNEE_HIDDEN: ReadonlySet<string> = new Set(["assignee", "previous"])

export function isAssigneeChange(entry: Pick<LeadHistoryEntry, "record" | "action">): boolean {
  return entry.record === null && entry.action === ACTION
}

const name = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null)

// "assigned the applicant to REHEMA JUMANNE", "changed the assignee from A to B",
// "removed the assignee, A".
export function assigneeSummary(entry: LeadHistoryEntry): string {
  const detail = new Map(entry.changes.map((c) => [c.field, c.to]))
  const assignee = name(detail.get("assignee"))
  const previous = name(detail.get("previous"))
  if (!assignee) return previous ? `removed the assignee, ${previous}` : "removed the assignee"
  return previous ? `changed the assignee from ${previous} to ${assignee}` : `assigned the applicant to ${assignee}`
}
