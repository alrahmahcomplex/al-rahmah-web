import { describe, expect, it } from "vitest"

import {
  skippedFileName,
  skippedFileRows,
  skippedRowsLabel,
} from "@/app/staff/applicants/import-messages"
import type { StudentImportSummary } from "@/lib/student-import"

// The applicant import sheet's words: refusals, the review's chips and
// counts, the Done title, and the history line an imported lead gets.

function summary(counts: Partial<Record<"create" | "joins-family" | "present" | "flagged" | "refused", number>>): StudentImportSummary {
  const full = { create: 0, "joins-family": 0, present: 0, flagged: 0, refused: 0, ...counts }
  const total = Object.values(full).reduce((a, b) => a + b, 0)
  return { ...full, total, skipped: total - full.create - full["joins-family"] }
}

describe("the review's counts", () => {
  const file = summary({ create: 3, "joins-family": 1, present: 1, flagged: 1, refused: 1 })

  it("puts only refused and flagged rows in the skipped file, not those already present", () => {
    expect(skippedFileRows(file)).toBe(2)
    expect(skippedRowsLabel(2)).toBe("Download the 2 skipped rows")
    expect(skippedRowsLabel(1)).toBe("Download the 1 skipped row")
    expect(skippedFileName("referrals-2027.csv")).toBe("referrals-2027-skipped.csv")
    expect(skippedFileName("Workbook.CSV")).toBe("Workbook-skipped.csv")
  })
})
