// Until part 7 of the school split (#622), a role that gains leads.view or
// payments.view with no school gains both schools
// (supabase/migrations/20270227100100_school_split_foundation.sql). Tests
// about other permission rules leave the schools out of what they compare;
// tests/integration/school-split-foundation.test.ts covers the schools.
export const SCHOOLS = ["school.primary", "school.secondary"]

export function withoutSchools(permissions: string[]): string[]
export function withoutSchools(permissions: string[] | null | undefined): string[] | null | undefined
export function withoutSchools(permissions: string[] | null | undefined) {
  return permissions?.filter((permission) => !SCHOOLS.includes(permission))
}
