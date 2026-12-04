import type { DeleteError, DeleteItem, DeletePreview } from "@/lib/services/record-delete"

// What the delete sheet is told. `gone`: someone deleted the record first.

export type PreviewOutcome =
  | { status: "ready"; preview: DeletePreview }
  | { status: "gone" }
  | { status: "refused"; error: DeleteError }

export type DeleteOutcome =
  | { status: "deleted" }
  | { status: "gone" }
  // The Fee schedule's year came into use after the sheet opened.
  | { status: "blocked"; usedBy: DeleteItem[] }
  | { status: "refused"; error: DeleteError }
