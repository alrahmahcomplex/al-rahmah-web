import type { ReApplicationField } from "@/lib/services/re-applications"
import { tanzaniaTime } from "@/lib/school-calendar"

// How the Re-applications screens word what a re-application holds.

export const FIELD_LABELS: Record<ReApplicationField, string> = {
  student_name: "Student name",
  father_full_name: "Father’s full name",
  class_name: "Class",
  enrollment_year: "Enrollment year",
  day_or_boarding: "Day or boarding",
  contact_name: "Parent or guardian name",
  relationship: "Relationship",
  relationship_description: "Relationship details",
  phone: "Phone",
  whatsapp: "WhatsApp",
  discount_code: "Discount code",
}

// A time in Tanzania, such as 6 Oct 2026, 09:30.
export function when(at: string): string {
  return tanzaniaTime(at)
}

// "Nothing differs", "1 field differs", "3 fields differ".
export function differingText(count: number): string {
  if (count === 0) return "Nothing differs"
  return count === 1 ? "1 field differs" : `${count} fields differ`
}

