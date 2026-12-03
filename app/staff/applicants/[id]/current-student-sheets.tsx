"use client"

import { useEffect, useRef, useState, useTransition } from "react"

import { Button, ClassPicker, Note, Sheet, toast } from "@/components/kit"
import type { LeadClass } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"

import { CLASS_LEVELS } from "../../check-in/new/model"
import { levelsSeen } from "../../no-access/class-move"
import { moveStudent, removeStudent } from "./current-student-actions"
import type { CurrentStudentOutcome } from "./current-student-outcome"

const LOST: CurrentStudentOutcome = {
  status: "refused",
  message: "The change could not be confirmed. Check your connection, reload the page and see whether it was saved.",
}

export type CurrentStudentSheet = "move" | "remove"

// "Move to another class" and "Remove from 2027" on the current student's
// page (#581, prototype Class Seat Map v24), for staff with
// current_students.manage. A seat's popover on the stream page opens the page
// with one of the two sheets open (`opening`).
export function CurrentStudentActions({
  leadId,
  name,
  className,
  year,
  opening,
  sees,
}: {
  leadId: string
  // In capitals.
  name: string
  className: LeadClass
  year: number
  opening: CurrentStudentSheet | null
  // The schools the viewer sees: a move goes only to their classes (ADR 0011).
  sees: readonly School[]
}) {
  const [open, setOpen] = useState<CurrentStudentSheet | null>(opening)
  // The sheet a seat's popover asked for opens once: a reload or Back must not open it again.
  useEffect(() => {
    if (!opening) return
    const url = new URL(window.location.href)
    url.searchParams.delete("do")
    window.history.replaceState(window.history.state, "", url)
  }, [opening])
  // Each opening starts a sheet afresh, with no refusal left from the last.
  const [round, setRound] = useState(0)
  const show = (sheet: CurrentStudentSheet) => {
    setRound((n) => n + 1)
    setOpen(sheet)
  }
  return (
    <>
      <Button variant="ghost" size="small" onClick={() => show("move")}>
        Move to another class
      </Button>
      <Button variant="ghost" size="small" onClick={() => show("remove")}>
        Remove from {year}
      </Button>
      <MoveSheet key={`move-${round}`} leadId={leadId} name={name} className={className} sees={sees} open={open === "move"} onOpenChange={(next) => setOpen(next ? "move" : null)} />
      <RemoveSheet key={`remove-${round}`} leadId={leadId} name={name} year={year} open={open === "remove"} onOpenChange={(next) => setOpen(next ? "remove" : null)} />
    </>
  )
}

function useRun() {
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  function run(action: () => Promise<CurrentStudentOutcome>, done: () => void, failed?: () => void) {
    setProblem(null)
    startTransition(async () => {
      let outcome: CurrentStudentOutcome
      try {
        outcome = await action()
      } catch {
        outcome = LOST
      }
      if (outcome.status === "done") done()
      else {
        setProblem(outcome.message)
        failed?.()
      }
    })
  }
  return { problem, pending, run }
}

function MoveSheet({
  leadId,
  name,
  className,
  sees,
  open,
  onOpenChange,
}: {
  leadId: string
  name: string
  className: LeadClass
  sees: readonly School[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { problem, pending, run } = useRun()
  // A move into the other school needs both schools, so its classes aren't offered.
  const levels = levelsSeen(CLASS_LEVELS, sees)
  // The first tap wins until its save ends.
  const choosing = useRef(false)
  return (
    <Sheet open={open} onOpenChange={(next) => !pending && onOpenChange(next)} placement="centre" title="Move to another class" hint={name} closeLabel="Close">
      <div className="lr-form" aria-busy={pending || undefined}>
        <ClassPicker
          label="School level"
          levels={levels}
          picked={className}
          defaultLevel={Math.min(1, levels.length - 1)}
          onPick={(cls: LeadClass) => {
            if (pending || choosing.current) return
            if (cls === className) return onOpenChange(false)
            choosing.current = true
            run(
              () => moveStudent(leadId, cls),
              () => {
                onOpenChange(false)
                toast(`Moved to ${cls}.`)
              },
              () => {
                choosing.current = false
              },
            )
          }}
        />
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
      </div>
    </Sheet>
  )
}

function RemoveSheet({
  leadId,
  name,
  year,
  open,
  onOpenChange,
}: {
  leadId: string
  name: string
  year: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { problem, pending, run } = useRun()
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      placement="centre"
      title={`Remove ${name} from ${year}?`}
      hint="Their seat goes to the next child waiting."
      closeLabel="Close"
      foot={
        <>
          <Button
            variant="bad"
            size="wide"
            pending={pending}
            onClick={() =>
              run(
                () => removeStudent(leadId),
                () => {
                  onOpenChange(false)
                  toast(`${name} is removed from ${year}.`)
                },
              )
            }
          >
            {pending ? "Removing…" : `Remove from ${year}`}
          </Button>
          <Button variant="ghost" size="wide" onClick={() => onOpenChange(false)} aria-disabled={pending || undefined}>
            Cancel
          </Button>
        </>
      }
    >
      {problem && (
        <Note tone="bad" role="alert">
          {problem}
        </Note>
      )}
    </Sheet>
  )
}
