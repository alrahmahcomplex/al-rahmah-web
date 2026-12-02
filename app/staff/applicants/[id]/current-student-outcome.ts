import type { AddParentError, CurrentStudentError } from "@/lib/services/current-students"

import type { CorrectionOutcome } from "./correction-outcome"

// What the current student's page says after Move, Remove or Add a parent
// (#581, prototype Class Seat Map v24). Few words.

export type CurrentStudentOutcome = { status: "done" } | { status: "refused"; message: string }

export function currentStudentOutcome(error: CurrentStudentError): CurrentStudentOutcome {
  switch (error) {
    case "has_payments":
      return { status: "refused", message: "A student with a payment stays." }
    case "no_change":
      return { status: "refused", message: "The student is in that class already." }
    case "forbidden":
      return { status: "refused", message: "Your role can't make this change." }
    case "closed":
      return { status: "refused", message: "This student has been removed already. Reload the page." }
    case "not_found":
      return { status: "refused", message: "This student could not be found. Reload the page." }
    case "invalid":
      return { status: "refused", message: "Choose a class." }
    case "unavailable":
      return { status: "refused", message: "The change could not be saved. Try again in a moment." }
  }
}

// Add a parent shares the lead page's form outcome, so its fields show their refusals the same way.
export function addParentOutcome(error: AddParentError): CorrectionOutcome {
  switch (error.kind) {
    case "invalid":
      return error.field === "phone"
        ? {
            status: "refused",
            field: "phone",
            message: "That phone number can't be read. Enter a Tanzanian number such as 0712 345 678, or an international number starting with +.",
          }
        : { status: "refused", field: "contact_name", message: "Enter the parent or guardian's full name." }
    case "has_parent":
      return { status: "refused", field: null, message: "A parent or guardian is on file already. Reload the page." }
    case "forbidden":
      return { status: "refused", field: null, message: "Your role can't make this change." }
    case "closed":
      return { status: "refused", field: null, message: "This student has been removed, so this can't be changed. Reload the page." }
    case "not_found":
      return { status: "refused", field: null, message: "This student could not be found. Reload the page." }
    case "unavailable":
      return { status: "refused", field: null, message: "The parent could not be saved. Try again in a moment." }
  }
}
