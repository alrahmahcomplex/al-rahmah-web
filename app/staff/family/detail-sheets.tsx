"use client"

import { useEffect, useId, useRef, useState } from "react"

import { answerPause, Button, ChoiceTiles, ClassPicker, FieldError, FieldStack, LockedFields, Note, SchoolFields, Sheet, toast, useSchoolFields } from "@/components/kit"
import { SAVE_LOST } from "@/lib/save"
import type { LeadPreviousSchool } from "@/lib/services/lead-details"
import { DAY_OR_BOARDING, type DayOrBoarding, type LeadClass } from "@/lib/services/leads"

import type { School } from "@/lib/services/no-access"

import { CLASS_LEVELS, REGIONS } from "../check-in/new/model"
import { ClassMoveQuestion, leavesSight, movedMessage, noLongerAssigned } from "../no-access/class-move"
import { savePreviousSchool } from "../applicants/[id]/sibling-actions"
import { saveStudent, useSheetSave, type StudentDetails } from "./saving"

// The Family page's sheets for one answer each (#512, prototype v54): the
// class, Day or boarding and the previous school. Each saves through the
// lead record's own action. The card mounts each sheet afresh for every edit,
// so a sheet starts from the record as it is now.


export function ClassSheet({
  details,
  sees,
  open,
  onOpenChange,
}: {
  details: StudentDetails
  // The schools the viewer sees: a class outside them asks first (#614 decision 4).
  sees: readonly School[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { problem, setProblem, pending, run } = useSheetSave()
  // The first tap wins until its save ends.
  const choosing = useRef(false)
  const [asking, setAsking] = useState<LeadClass | null>(null)
  function move(cls: LeadClass) {
    choosing.current = true
    run(
      () => saveStudent(details.leadId, { className: cls }),
      (outcome) => {
        onOpenChange(false)
        toast(
          leavesSight(cls, sees)
            ? movedMessage(details.studentName, cls, outcome.assigneeCleared)
            : `Class changed to ${cls}. The fee is worked out again.${noLongerAssigned(outcome.assigneeCleared)}`,
        )
      },
      (reason) => {
        choosing.current = false
        setProblem(reason)
      },
    )
  }
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      busy={pending}
      placement="centre"
      title="Choose a class"
      hint={details.studentName}
      closeLabel="Close"
    >
      <FieldStack aria-busy={pending || undefined}>
        <ClassPicker
          label="School level"
          levels={CLASS_LEVELS}
          picked={asking ?? details.className}
          defaultLevel={1}
          onPick={(cls: LeadClass) => {
            if (pending || choosing.current) return
            setAsking(null)
            if (cls === details.className) return onOpenChange(false)
            if (leavesSight(cls, sees)) return setAsking(cls)
            move(cls)
          }}
        />
        {asking && (
          <ClassMoveQuestion
            studentName={details.studentName}
            to={asking}
            from={details.className}
            pending={pending}
            onMove={() => !choosing.current && move(asking)}
            onKeep={() => setAsking(null)}
          />
        )}
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
      </FieldStack>
    </Sheet>
  )
}

export function BoardingSheet({ details, open, onOpenChange }: { details: StudentDetails; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { problem, setProblem, pending, run } = useSheetSave()
  const [picked, setPicked] = useState<DayOrBoarding>(details.dayOrBoarding)
  // The first pick wins: a second tap before its save ends is ignored, so two quick taps never save twice.
  const choosing = useRef(false)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )
  const id = useId()
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        // From the pick until its save ends, the sheet stays: the save always finishes in this sheet.
        if (pending || choosing.current) return
        onOpenChange(next)
      }}
      placement="centre"
      title="Day or boarding?"
      hint={details.studentName}
      closeLabel="Close"
    >
      <FieldStack>
        <LockedFields locked={pending}>
          <ChoiceTiles
            name={`${id}-board`}
            layout="two"
            big
            legend={<span className="sr-only">Day or boarding</span>}
            options={DAY_OR_BOARDING.map((value) => ({ value, label: value }))}
            value={picked}
            onChange={(value) => {
              if (choosing.current || pending) return
              choosing.current = true
              const next = value as DayOrBoarding
              setPicked(next)
              timer.current = window.setTimeout(() => {
                timer.current = null
                if (next === details.dayOrBoarding) return onOpenChange(false)
                run(
                  () => saveStudent(details.leadId, { dayOrBoarding: next }),
                  () => {
                    onOpenChange(false)
                    toast("Saved. The fee is worked out again.")
                  },
                  (reason) => {
                    // Refused: the sheet stays, and another pick may try again.
                    choosing.current = false
                    setProblem(reason)
                  },
                )
              }, answerPause())
            }}
          />
        </LockedFields>
        {problem && (
          <Note tone="bad" role="alert">
            {problem}
          </Note>
        )}
      </FieldStack>
    </Sheet>
  )
}

export function SchoolSheet({
  leadId,
  studentName,
  school,
  open,
  onOpenChange,
}: {
  leadId: string
  studentName: string
  school: LeadPreviousSchool
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const fields = useSchoolFields(school?.kind === "school" ? school : null)
  const { problem, setProblem, pending, run } = useSheetSave()
  const id = useId()

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    // The lead's rule (#511): another school or a new region abroad needs its country picked, the saved one again
    // included; private or public alone keeps the saved one, or none on a school saved before the country list.
    const checked = fields.check()
    if (!checked.ok) return setProblem(checked.problem)
    run(
      async () => {
        try {
          const outcome = await savePreviousSchool(leadId, {
            kind: "school",
            name: checked.savedName,
            type: checked.type,
            region: checked.region,
            // Private or public alone sends no country: the record keeps the one stored, a colleague's correction included.
            ...(checked.sendCountry && checked.country ? { country: checked.country } : {}),
          })
          return outcome.status === "saved" ? outcome : { status: "refused", field: null, message: outcome.message }
        } catch {
          return { status: "refused", field: null, message: SAVE_LOST }
        }
      },
      () => {
        onOpenChange(false)
        toast("Previous school saved.")
      },
    )
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      busy={pending}
      placement="centre"
      title="Previous school"
      hint={studentName}
      closeLabel="Close"
      foot={
        <Button type="submit" form={`${id}-form`} size="wide" chevron pending={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      }
    >
      <FieldStack as="form" id={`${id}-form`} noValidate onSubmit={submit}>
        <LockedFields locked={pending}>
          <FieldStack>
            <SchoolFields school={fields} id={id} regions={REGIONS} errorId={problem ? `${id}-error` : undefined} onChange={() => setProblem(null)} />
          </FieldStack>
        </LockedFields>
        <FieldError id={`${id}-error`} message={problem ?? undefined} />
      </FieldStack>
    </Sheet>
  )
}
