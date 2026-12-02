import { useId } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import { Avatar } from "./avatar"
import "./kit.css"
import "./school-parts.css"

// The parts for a student in a school the viewer can't see (school split,
// #614, prototype v6): the School tag's words, the padlock line, and the
// Family page's card for such a student. Name and class only.

export type School = "primary" | "secondary"

/** "Primary school", as the School tag says it. */
export const SCHOOL_NAME: Record<School, string> = { primary: "Primary school", secondary: "Secondary school" }

/** The padlock line under a student in the other school: "In the primary school. Only the name and class show here." */
export function OtherSchoolLine({ school, className }: { school: School; className?: string }) {
  return (
    <p className={cn("kit-oth-line", className)}>
      <Icon name="lock" size={16} />
      <span>In the {SCHOOL_NAME[school].toLowerCase()}. Only the name and class show here.</span>
    </p>
  )
}

/**
 * A Family page card for a student in a school the viewer can't see: the
 * avatar, NAME · CLASS on one line with no "Class" label, then the padlock
 * line. Lavender Chrome, a dashed edge and no shadow, so it reads as out of
 * reach. It sits below the viewer's own students.
 */
export function OtherSchoolCard({
  name,
  studentClass,
  school,
  headingId,
  level = 2,
  className,
}: {
  /** The student's name, in capitals. */
  name: string
  /** "STD 3". */
  studentClass: string
  school: School
  /** The heading's id; one is made when left out. The card is a region named by the student. */
  headingId?: string
  /** 2 on the Family page; 3 where the card sits under another heading. */
  level?: 2 | 3
  className?: string
}) {
  const Heading = level === 2 ? "h2" : "h3"
  const madeId = useId()
  const titleId = headingId ?? madeId
  return (
    <section className={cn("kit-card kit-oth", className)} aria-labelledby={titleId}>
      <div className="kit-oth-head">
        <Avatar initials={(name.trim()[0] ?? "?").toUpperCase()} size={40} />
        <div className="kit-oth-who">
          <Heading id={titleId} className="kit-oth-name">
            {name}
          </Heading>
          <span className="kit-dot" aria-hidden="true">
            ·
          </span>
          <span className="kit-oth-cls">{studentClass}</span>
        </div>
      </div>
      <OtherSchoolLine school={school} />
    </section>
  )
}
