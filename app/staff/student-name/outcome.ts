import { correctionOutcome } from "@/app/staff/applicants/[id]/correction-outcome"
import type { InvalidField } from "@/lib/services/leads"
import type { NameSibling, StudentNameError, StudentNameSaved } from "@/lib/services/student-name"

// What the name sheet and the record's father form are told after a name
// save (#797).
export type NameSaveOutcome =
  | ({ status: "saved" } & Omit<StudentNameSaved, "assigneeCleared" | "siblingIds">)
  // The father's name changed on a student whose siblings hold the old one:
  // nothing was saved; ask where the new name goes.
  | { status: "choose"; father: string; siblings: NameSibling[] }
  | { status: "refused"; field: InvalidField | null; message: string }

const refused = (message: string): NameSaveOutcome => ({ status: "refused", field: null, message })

export function nameSaveRefusal(error: StudentNameError | "no_access"): NameSaveOutcome {
  if (error === "no_access") return refused("This application could not be found. Reload the page.")
  switch (error.kind) {
    case "father-choice":
      return { status: "choose", father: error.fatherFullName, siblings: error.siblings }
    case "siblings-changed":
      return refused("The sibling group changed. Reload the page and try again.")
    case "father-changed":
      return refused("The father’s name changed since you opened this. Reload the page and try again.")
    case "sibling-not-seen":
      return refused("A sibling is in a school you can’t see. Nothing was saved.")
    case "request-refused":
      return refused("The Sibling request could not be sent. Nothing was saved.")
    default: {
      const outcome = correctionOutcome(error)
      if (outcome.status === "duplicate") {
        return refused(`This change would make the student a duplicate of ${outcome.admissionNumber}, which is already on file. Nothing was changed.`)
      }
      return outcome.status === "refused" ? outcome : refused("The change could not be saved. Nothing was changed. Try again in a moment.")
    }
  }
}
