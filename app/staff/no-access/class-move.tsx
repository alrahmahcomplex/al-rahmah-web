"use client"

import { Button, Note } from "@/components/kit"
import type { LeadClass } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import { schoolOfClass } from "@/lib/school-of-class"

import "./class-move.css"

// A class change into a school the viewer can't see (#614 decision 4,
// prototype v6): the screen asks first, then says who is no longer assigned.

/** Whether moving into `className` takes the student out of the viewer's sight. */
export function leavesSight(className: LeadClass, sees: readonly School[]): boolean {
  return !sees.includes(schoolOfClass(className))
}

/** The class levels with only the classes in the viewer's schools; a level left empty goes. */
export function levelsSeen<L extends { classes: readonly LeadClass[] }>(levels: readonly L[], sees: readonly School[]): L[] {
  return levels.flatMap((level) => {
    const classes = level.classes.filter((c) => !leavesSight(c, sees))
    return classes.length ? [{ ...level, classes }] : []
  })
}

/** " IDRISA MOHAMED is no longer assigned." after any class change that removed the assignee, or nothing. */
export function noLongerAssigned(assigneeCleared: string | null | undefined): string {
  return assigneeCleared ? ` ${assigneeCleared} is no longer assigned.` : ""
}

/** "HALIMA moved to FORM 1. IDRISA MOHAMED is no longer assigned." */
export function movedMessage(studentName: string, className: LeadClass, assigneeCleared: string | null | undefined): string {
  return `${studentName} moved to ${className}.${noLongerAssigned(assigneeCleared)}`
}

/** The question under the classes: the Note, then Move to and Keep. */
export function ClassMoveQuestion({
  studentName,
  to,
  from,
  pending,
  onMove,
  onKeep,
}: {
  studentName: string
  to: LeadClass
  from: LeadClass
  pending: boolean
  onMove: () => void
  onKeep: () => void
}) {
  return (
    <div className="ns-move">
      <Note tone="wait" role="alert">
        <b>
          {to} is in the {schoolOfClass(to)} school.
        </b>{" "}
        You won’t see {studentName} after this.
      </Note>
      <div className="ns-move-act">
        <Button size="small" pending={pending} onClick={onMove}>
          Move to {to}
        </Button>
        <Button variant="ghost" size="small" disabled={pending} onClick={onKeep}>
          Keep {from}
        </Button>
      </div>
    </div>
  )
}
