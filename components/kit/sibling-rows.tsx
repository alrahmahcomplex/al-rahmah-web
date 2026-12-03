"use client"

import Link from "next/link"
import type { ReactNode } from "react"

import type { LeadClosure, LeadStatus } from "@/lib/services/leads"
import { cn } from "@/lib/utils"

import { StatusChip, Tag, type TagTone } from "./chips"
import "./kit.css"
import { OtherSchoolLine, type School } from "./school"
import "./school-parts.css"

/** The Sibling rule, said once under the group. */
export const SIBLING_FEE_RULE = "Same father’s name: one full fee, 10% off the others."

/** A child the viewer can see: the name opens their record (`href` or `onOpen`), except on the child's own record (`here`). */
export type SiblingRowSeen = {
  key: string
  /** In capitals. */
  name: string
  /** "FORM 2". */
  studentClass: string
  status: LeadStatus | LeadClosure
  /** "Full fee" (line) or "Sibling 10%" (ok). */
  fee: { text: string; tone?: TagTone }
  here?: boolean
  href?: string
  onOpen?: () => void
  /** A prompt to act on this child, under the line, in the wait tone: "Granted: fee edit needed." */
  note?: ReactNode
}

/** A child in a school the viewer can't see: name and class only, then the padlock line. */
export type SiblingRowOther = { key: string; name: string; studentClass: string; otherSchool: School }

export type SiblingRow = SiblingRowSeen | SiblingRowOther

function Name({ row }: { row: SiblingRowSeen }) {
  if (row.here) return <b>{row.name}</b>
  if (row.href)
    return (
      <Link href={row.href} className="kit-sib-name">
        {row.name}
      </Link>
    )
  if (row.onOpen)
    return (
      <button type="button" className="kit-sib-name" onClick={row.onOpen}>
        {row.name}
      </button>
    )
  return <b>{row.name}</b>
}

/**
 * The Sibling group's children (school split, prototype v6): one line a
 * child, NAME · CLASS · status Tag, the fee Tag on the right, and under it a
 * child's prompt to act (`note`), if any; the child whose record this is in
 * Lavender Chrome. A child in the other school shows only
 * the name and class, with the padlock line. The fee rule is said once, at
 * the foot. The card's heading and its requests stay with the screen.
 */
export function SiblingRows({ rows, className }: { rows: readonly SiblingRow[]; className?: string }) {
  return (
    <div className={cn("kit-sib", className)}>
      <ul className="kit-sib-list">
        {rows.map((row) =>
          "otherSchool" in row ? (
            <li key={row.key} className="kit-sib-m" data-other="">
              <div className="kit-sib-top">
                <span className="kit-sib-who">
                  <b>{row.name}</b>
                  <span className="kit-dot" aria-hidden="true">
                    ·
                  </span>
                  <span className="kit-sib-cls">{row.studentClass}</span>
                </span>
              </div>
              <OtherSchoolLine school={row.otherSchool} />
            </li>
          ) : (
            <li key={row.key} className="kit-sib-m" data-here={row.here ? "" : undefined} aria-current={row.here || undefined}>
              <div className="kit-sib-top">
                <span className="kit-sib-who">
                  <Name row={row} />
                  <span className="kit-dot" aria-hidden="true">
                    ·
                  </span>
                  <span className="kit-sib-cls">{row.studentClass}</span>
                  <StatusChip status={row.status} />
                </span>
                <Tag tone={row.fee.tone}>{row.fee.text}</Tag>
              </div>
              {row.note && <p className="kit-sib-note">{row.note}</p>}
            </li>
          ),
        )}
      </ul>
      <p className="kit-sib-foot">{SIBLING_FEE_RULE}</p>
    </div>
  )
}
