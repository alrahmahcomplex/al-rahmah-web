import type { School } from "@/lib/services/no-access"
import { BAND_CLASSES } from "@/lib/services/fees"
import type { LeadClass } from "@/lib/services/leads"

// Which school a class is in (school split, ADR 0011): FORM 1 to FORM 4 the
// secondary, every other class the primary. The database's school_of_class
// reads the same fee bands.
export function schoolOfClass(className: LeadClass): School {
  return BAND_CLASSES.secondary.includes(className) ? "secondary" : "primary"
}
