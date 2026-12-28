// The columns Export full data carries, in CSV order.
// Shared between lib/services/student-export.ts and the Audit page's plain
// words so export_log entries name each column the way the export does.

export const EXPORT_COLUMNS = [
  { key: "admission_number", header: "Admission Number" },
  { key: "student_name", header: "Student name" },
  { key: "class_name", header: "Class" },
  { key: "enrollment_year", header: "Enrollment year" },
  { key: "day_or_boarding", header: "Day or boarding" },
  // The child's answer, Boy or Girl; empty when there is none (#449).
  { key: "gender", header: "Boy or girl" },
  { key: "status", header: "Status" },
  { key: "status_since", header: "Status since" },
  { key: "visit_date", header: "Visit date" },
  { key: "discount_code", header: "Discount code" },
  { key: "discount_holder", header: "Agent or Promo name" },
  { key: "pre_form_one", header: "Pre-Form One" },
  { key: "imported", header: "Imported" },
  { key: "guardian_name", header: "Parent name" },
  { key: "relationship", header: "Relationship" },
  { key: "guardian_phone", header: "Parent phone" },
  { key: "guardian_whatsapp", header: "WhatsApp" },
  { key: "interview_fee_status", header: "Interview fee status" },
  { key: "interview_fee_amount", header: "Interview fee (TZS)" },
  { key: "interview_result", header: "Interview result" },
  { key: "interview_score", header: "Interview score" },
  { key: "school_fee", header: "School fee (TZS)" },
  { key: "school_fee_paid", header: "School fee paid (TZS)" },
  { key: "school_fee_discount", header: "School fee discount" },
  { key: "follow_up_notes", header: "Follow-up notes" },
  { key: "declined_reason", header: "Declined reason" },
  { key: "declined_explanation", header: "Declined explanation" },
  { key: "closure", header: "Closure" },
  { key: "history_count", header: "History entries" },
] as const satisfies readonly { key: string; header: string }[]

export type ExportColumn = (typeof EXPORT_COLUMNS)[number]["key"]
