import type { LastNameFrom } from "@/lib/names"
import { MAX_STUDENTS_PER_FORM } from "@/lib/services/leads"
import { list } from "@/lib/sibling-sentences"

// The Family page (#512): the students one Register students or Check-in save
// made or completed, by their lead ids in the address,
// /staff/family?students=<id>,<id>. Nothing in the database ties them
// together, so the page shows exactly the ids it is given. Opened from a
// student's record (#514), /staff/family?student=<id>, it shows every child
// on that student's custodian instead.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const FAMILY_MIN = 2
export const FAMILY_MAX = MAX_STUDENTS_PER_FORM

/** The page's address for these students, in the order the form saved them. */
export const familyHref = (leadIds: readonly string[]) => `/staff/family?students=${leadIds.join(",")}`

/** The page's address from a student's record: every child on the student's custodian. */
export const custodianFamilyHref = (leadId: string) => `/staff/family?student=${leadId}`

/**
 * The fees card's title. From a form, the fees are this year's. From a
 * record (#514), an older child's fees may be of an older year, so the title
 * names it; fees of several years each say their own year in the caption.
 */
export function feesTitle(years: readonly number[], fromRecord: boolean): string {
  const distinct = [...new Set(years)]
  if (distinct.length > 1) return "School fees"
  return fromRecord && distinct.length === 1 ? `School fees for ${distinct[0]}` : "School fees this year"
}

/**
 * Who the Family page from a record shows (#514): `ids`, the children on the
 * custodian the viewer sees, oldest first, the record's own student always
 * among them; `others`, the custodian's children in a school the viewer
 * can't see. A child of an unconfirmed Admission form match is not on the
 * custodian, so it is in neither.
 */
export function custodianMembers<H extends { leadId: string; unconfirmed: boolean }>(
  leadId: string,
  children: readonly { id: string }[],
  hidden: readonly H[],
): { ids: string[]; others: H[] } {
  const ids = children.map((child) => child.id)
  // Moved to another custodian between the reads: still the page's own student.
  if (!ids.includes(leadId)) ids.unshift(leadId)
  return { ids, others: hidden.filter((child) => !child.unconfirmed && !ids.includes(child.leadId)) }
}

/** The lead id in `?student=`, or null when the address doesn't name exactly one lead. */
export function parseFamilyStudent(param: string | string[] | undefined): string | null {
  if (typeof param !== "string") return null
  const id = param.trim().toLowerCase()
  return UUID.test(id) ? id : null
}

/**
 * The lead ids in `?students=`, or null when the address doesn't name 2 to 8
 * different leads. The ids keep their order: the form's order.
 */
export function parseFamilyIds(param: string | string[] | undefined): string[] | null {
  if (typeof param !== "string") return null
  const ids = param.split(",").map((id) => id.trim().toLowerCase())
  if (ids.length < FAMILY_MIN || ids.length > FAMILY_MAX) return null
  if (!ids.every((id) => UUID.test(id))) return null
  if (new Set(ids).size !== ids.length) return null
  return ids
}

const words = (name: string | null) => (name ?? "").trim().split(/\s+/).filter(Boolean)
// Names are stored in capitals; a title shows them as words.
const asWord = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()

/**
 * "The Mrisho family" when every student's father has the same last name,
 * otherwise "The family of Neema, Hamisi and Zawadi" (owner, prototype v54).
 */
export function familyTitle(students: readonly { studentName: string; fatherFullName: string | null; lastNameFrom?: LastNameFrom | null }[]): string {
  const lasts = new Set(students.map((s) => nameParts(s.studentName, s.fatherFullName, s.lastNameFrom).fatherLast.toLowerCase()))
  const [last] = lasts
  if (lasts.size === 1 && last) return `The ${last.split(" ").map(asWord).join(" ")} family`
  return `The family of ${list(students.map((s) => asWord(words(s.studentName)[0] ?? s.studentName)), "and")}`
}

/** A student's full name from its parts: the student's own name, then the father's first and last names (20261223100100). */
export function studentNameOf(first: string, fatherFirst: string, fatherLast: string): string {
  return [first, fatherFirst, fatherLast]
    .map((part) => part.trim().replace(/\s+/g, " ").toUpperCase())
    .filter(Boolean)
    .join(" ")
}

/**
 * The stored student name with only the student's own name changed: the rest
 * of the stored name is kept word for word, so a last name of two words, or
 * a name the boxes can't split, is never cut short. `storedOwn` is the own
 * name the boxes showed for the stored name. Null when the stored name does
 * not start with it and go on after it; the name is then built from the boxes.
 */
export function withOwnName(storedName: string, storedOwn: string, first: string): string | null {
  const stored = words(storedName)
  const own = words(storedOwn)
  const starts = own.length > 0 && own.length < stored.length && own.every((word, i) => word.toLowerCase() === stored[i].toLowerCase())
  const typed = first.trim().replace(/\s+/g, " ").toUpperCase()
  return starts && typed ? [typed, ...stored.slice(own.length)].join(" ") : null
}

export type NameParts = { firstName: string; fatherFirst: string; fatherMiddle: string; fatherLast: string }

/**
 * The name boxes for a stored student and father: the student's own name and
 * the father's three. With `father_middle`, the student's name ends with the
 * father's first name and his middle name; otherwise it ends with his first
 * name and his last name. Matching the longest run of words keeps a two-word
 * last name ("DE SOUZA") or two-word middle name whole. A name not built that
 * way gives its first word, and the father's first word, middle words and
 * last word.
 */
export function nameParts(studentName: string, fatherFullName: string | null, lastNameFrom?: LastNameFrom | null): NameParts {
  const name = words(studentName)
  const father = words(fatherFullName)
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((word, i) => word.toLowerCase() === b[i].toLowerCase())
  if (lastNameFrom === "father_middle") {
    // m: how many words after the father's first name are his middle name. At least one word stays for his last name.
    for (let m = father.length - 2; m >= 1 && father.length >= 3; m--) {
      const tail = [father[0], ...father.slice(1, 1 + m)]
      if (name.length > tail.length && same(name.slice(-tail.length), tail)) {
        return {
          firstName: name.slice(0, -tail.length).join(" "),
          fatherFirst: father[0],
          fatherMiddle: father.slice(1, 1 + m).join(" "),
          fatherLast: father.slice(1 + m).join(" "),
        }
      }
    }
  } else {
    // k: how many of the father's last words are his last name. At least one word stays for his middle name when he has three or more.
    for (let k = Math.max(1, father.length - 2); k >= 1 && father.length >= 2; k--) {
      const tail = [father[0], ...father.slice(-k)]
      if (name.length > tail.length && same(name.slice(-tail.length), tail)) {
        return { firstName: name.slice(0, -tail.length).join(" "), fatherFirst: father[0], fatherMiddle: father.slice(1, -k).join(" "), fatherLast: father.slice(-k).join(" ") }
      }
    }
  }
  return {
    firstName: name[0] ?? "",
    fatherFirst: father[0] ?? "",
    fatherMiddle: father.length > 2 ? father.slice(1, -1).join(" ") : "",
    fatherLast: father.length > 1 ? father[father.length - 1] : "",
  }
}

/** Groups students by the custodian they sit on, in the order the students come. */
export function byCustodian<S extends { contactId: string }>(students: readonly S[]): { contactId: string; members: S[] }[] {
  const groups = new Map<string, S[]>()
  for (const s of students) groups.set(s.contactId, [...(groups.get(s.contactId) ?? []), s])
  return [...groups].map(([contactId, members]) => ({ contactId, members }))
}
