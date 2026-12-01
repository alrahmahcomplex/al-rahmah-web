import type { Bilingual } from "@/lib/import"
import type { CurrentStudentImportError } from "@/lib/services/current-student-import"

// What the head reads when a step of the import of current students is
// refused. A file problem is bilingual, as in the other imports; the rest is
// the staff side's English.

export type ImportMessage = { en: string; sw?: string } | Bilingual

export type ImportRefusal = CurrentStudentImportError | { kind: "signed-out" }

// A check whose answer never arrived. It saves nothing, so trying again is safe.
export const CHECK_LOST: ImportMessage = { en: "The file could not be checked. Check your connection, then choose the file again." }

// A confirm or undo whose answer never arrived: it may have been saved.
// Checking the same file again settles it, as students on file are left as they are.
export const SAVE_LOST: ImportMessage = {
  en: "We couldn't tell whether this was saved. Open Seats to see who is on file, or check the same file again: students already on file are left as they are.",
}

export function importMessage(error: ImportRefusal): ImportMessage {
  switch (error.kind) {
    case "signed-out":
      return { en: "You're signed out. Sign in again, then choose the file again." }
    case "forbidden":
      return { en: "Only staff who may import current students can do this." }
    case "invalid":
      return error.field === "year"
        ? { en: "Students can be imported only for the Current admission year or a later one." }
        : { en: "This check can't be saved as it is. Choose the file again." }
    case "no-schedule":
      return { en: "The School fee for this year is not set yet. Set it on Fees, then import." }
    case "nothing-to-import":
      return { en: "No row creates a student, so there is nothing to import." }
    case "not-found":
      return { en: "This import was not found." }
    case "nothing-to-withdraw":
      return { en: "This import is already undone." }
    case "unavailable":
      return { en: "This could not be done just now. Try again in a moment." }
    case "uncertain":
      return SAVE_LOST
  }
}
