// The school split (ADR 0011): a student in a school the caller may not see.
// The database's require_lead_access raises `no_access` with the student's
// school as its detail; a service meeting it hands it on as this result.
// Until the No access screens (part 6), a screen may treat it like
// not-found.

export type School = "primary" | "secondary"

export type NoAccess = { ok: false; error: "no_access"; school: School }

// The no_access refusal in `error`, or null for any other error or none.
export function noAccess(error: { message?: string; details?: string | null } | null | undefined): NoAccess | null {
  if (error?.message !== "no_access") return null
  let school: School = "primary"
  try {
    if ((JSON.parse(error.details ?? "") as { school?: unknown }).school === "secondary") school = "secondary"
  } catch {
    // require_lead_access always gives the school; a missing one reads as
    // primary, which the screen shows the same way.
  }
  return { ok: false, error: "no_access", school }
}

// Until part 6 a screen meets no_access as its own not-found: `notFound` is
// that screen's not-found error, which stands in for the refusal.
export function asNotFound<E>(error: E | "no_access", notFound: E): E {
  return error === "no_access" ? notFound : error
}
