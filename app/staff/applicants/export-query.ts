// The export sheet's choices as the export route's fields (export/route.ts
// reads them back with parseExportRequest). The sheet posts these pairs as
// the body of its form, so what the form sends and what this module builds
// are the same thing.
//
//   preset   class, calls, codes, full or custom
//   col      one per ticked choice, for custom only
//   scope    shown (the list as filtered now), year or all
//   year     the Enrollment year, for scope=year
//   ids      for scope=shown: every applicant the list shows, on every page,
//            in its order, comma-separated

export const EXPORT_PATH = "/staff/applicants/export"

export type ExportScope = "shown" | "year" | "all"

export type ExportRequest = {
  preset: string
  // Choice keys (EXPORT_CHOICES), used only by the custom preset.
  choices: readonly string[]
  scope: ExportScope
  year?: number
  // The applicants the list shows, in its order.
  shownIds: readonly string[]
}

export function exportParams(request: ExportRequest): [string, string][] {
  const out: [string, string][] = [
    ["preset", request.preset],
    ["scope", request.scope],
  ]
  if (request.preset === "custom") for (const choice of request.choices) out.push(["col", choice])
  if (request.scope === "year" && request.year !== undefined) out.push(["year", String(request.year)])
  if (request.scope === "shown") out.push(["ids", request.shownIds.join(",")])
  return out
}
