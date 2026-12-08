import { BAND_CLASSES, type FeeBand } from "@/lib/services/fees"

// The three instalments, as each screen labels and keys them.
export const INSTALMENTS = [
  ["First", "first"],
  ["Second", "second"],
  ["Third", "third"],
] as const

// The classes in a band, such as "STD 1 to STD 4" or "DAY CARE, KG 1, KG 2".
export function bandClasses(band: FeeBand): string {
  const classes = BAND_CLASSES[band]
  return classes.length > 3 ? `${classes[0]} to ${classes[classes.length - 1]}` : classes.join(", ")
}
