import { formatDate } from "@/lib/school-calendar"
import type { CheckInSearch } from "@/lib/services/check-in-search"
import { searchWords, wordMarks, type Mark } from "@/lib/staff-search"

// What Home's check-in bar shows as you type (prototype
// TP1NeoihcdmrhDAmnuuPXY v1), worked out on the server from the search
// service's rows: each row's words, marks and the page it opens. Pure, so
// the tests read the same rows the bar draws.

export type Marked = { text: string; marks: Mark[] }

export type CheckInRowView = {
  key: string
  href: string
  /** The name in capitals, the typed starts of its parts marked. */
  title: Marked
  /** "ADMSN-00312 · KG 2 · Applied 21 Nov", the number marked when it matched. */
  caption: Marked[]
  /** "Family of N" when brothers or sisters wait too; null for one child. */
  family: number | null
}

export type CheckInView =
  | { kind: "rows"; count: number; rows: CheckInRowView[] }
  | { kind: "checked-in"; name: string; visitedOn: string; href: string }
  // An exact Admission Number of a current student (#581): no check-in for them, only their page.
  | { kind: "current-student"; name: string; href: string }
  | { kind: "none" }

const plain = (text: string): Marked => ({ text, marks: [] })
const digitsOf = (text: string) => text.replace(/\D/g, "").replace(/^0+/, "")

/** "21 Nov" in this year, "21 Nov 2025" in another. */
export function dayLabel(date: string, today: string): string {
  const label = formatDate(date)
  return date.slice(0, 4) === today.slice(0, 4) ? label.replace(/ \d{4}$/, "") : label
}

// Whether a word typed found the Admission Number: digits from the start of
// its number, or with letters, part of it as typed (studentFilters' rule).
function numberMatched(admissionNumber: string, words: readonly string[]): boolean {
  return words.some((word) => {
    const bare = word.replace(/^admsn-?(?=\d+$)/, "")
    if (/^\d+$/.test(bare)) return digitsOf(bare) !== "" && digitsOf(admissionNumber).startsWith(digitsOf(bare))
    return /\d/.test(bare) && admissionNumber.toLowerCase().includes(bare)
  })
}

/**
 * The rows for the search service's answer. `checkInHref` is where a
 * waiting child opens for this staff member: check-in when they may check
 * in, else null and the student's record, as Find the family opens it.
 */
export function checkInView(query: string, found: CheckInSearch, today: string, checkInHref: (leadId: string) => string | null): CheckInView {
  const record = (leadId: string) => `/staff/applicants/${leadId}`
  if (found.rows.length === 0) {
    if (found.currentStudent) return { kind: "current-student", name: found.currentStudent.studentName.toUpperCase(), href: record(found.currentStudent.leadId) }
    const done = found.checkedIn
    return done ? { kind: "checked-in", name: done.studentName.toUpperCase(), visitedOn: dayLabel(done.visitDate, today), href: record(done.leadId) } : { kind: "none" }
  }
  const words = searchWords(query)
  const exact = /^(admsn[\s-]*)?\d{5}$/i.test(query.trim())
  return {
    kind: "rows",
    count: found.count,
    rows: found.rows.map((child) => {
      const name = child.studentName.toUpperCase()
      const number = exact || numberMatched(child.admissionNumber, words)
      return {
        key: child.leadId,
        href: checkInHref(child.leadId) ?? record(child.leadId),
        title: { text: name, marks: exact ? [] : wordMarks(name, words) },
        caption: [
          { text: child.admissionNumber, marks: number ? [[0, child.admissionNumber.length]] : [] },
          plain(child.className),
          plain(`Applied ${dayLabel(child.sentOn, today)}`),
        ],
        family: child.familyWaiting > 1 ? child.familyWaiting : null,
      }
    }),
  }
}
