// Export full data's choice as its route's fields (route.ts reads them back
// with parseFullExport). The sheet posts these pairs as the body of its form,
// so what the form sends and what this module builds are the same thing.
//
//   scope    shown (the list as filtered now), year or all
//   year     the Enrollment year, for scope=year
//   ids      for scope=shown: every applicant the list shows, on every page,
//            in its order, comma-separated

export const FULL_EXPORT_PATH = "/staff/applicants/export/full"

export type FullExportScope = "shown" | "year" | "all"

export type FullExportRequest = {
  scope: FullExportScope
  year?: number
  // The applicants the list shows, in its order.
  shownIds: readonly string[]
}

export function fullExportParams(request: FullExportRequest): [string, string][] {
  const out: [string, string][] = [["scope", request.scope]]
  if (request.scope === "year" && request.year !== undefined) out.push(["year", String(request.year)])
  if (request.scope === "shown") out.push(["ids", request.shownIds.join(",")])
  return out
}
