import type { NotThisChildError } from "@/lib/services/re-applications"

// What Not this child is told after it asks (#590).
export type NotThisChildOutcome = { status: "made" } | { status: "refused"; message: string }

const REFUSED: Record<NotThisChildError | "signed-out", string> = {
  forbidden: "You don't have permission to review re-applications.",
  "not-found": "This re-application could not be found. Reload the page and try again.",
  "not-matched-by-name": "This form was matched by the parent's phone. Reload the page.",
  "already-used": "A new application was already made from this form. Reload the page to see it.",
  "has-parent": "The student has a parent on file now. Reload the page.",
  duplicate: "Another application already has this child and phone. Reload the page.",
  unavailable: "The new application could not be made just now. Try again in a moment.",
  "signed-out": "Your session has ended. Sign in again, then try again.",
}

export function notThisChildOutcome(
  result: { ok: true } | { ok: false; error: NotThisChildError | "signed-out" },
): NotThisChildOutcome {
  return result.ok ? { status: "made" } : { status: "refused", message: REFUSED[result.error] }
}
