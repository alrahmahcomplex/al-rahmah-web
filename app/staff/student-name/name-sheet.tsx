"use client"

import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState, useTransition } from "react"

import { LastNameChoice, StudentNameBoxes, type StudentName } from "@/components/guided-form"
import { Button, FieldError, FieldStack, LiveName, LockedFields, Sheet, toast } from "@/components/kit"
import type { LastNameFrom } from "@/lib/names"

import { clean, norm } from "../applicants/[id]/father-school"
import { nameParts, studentNameOf, withOwnName } from "../family/model"
import type { NameChangeInput } from "./actions"
import { stepTitle, useNameSave } from "./father-step"

// Change the name (#512, prototype v54; shared since #797): the student's own
// name, the father's three names as on the birth certificate, and which of
// the father's names ends the student's name (his last name or his middle
// name, #511). The Family page opens it, and the Interviews table will.
//
// - It saves at once, in one call with the father's name. When the father's
//   name changes on a student whose siblings hold the old one, the same sheet
//   turns into the sibling step (father-step.tsx): where the new name goes.
//   Its round Back returns to the names as typed; closing saves nothing.
// - When all four parts are present and the built name matches, the save
//   sends the parts, so `last_name_from` is stored or preserved.
// - When the father's first name and the chosen last-name part didn't change,
//   the stored rest of the student's name is kept word for word
//   (withOwnName), so a mismatched or imported spelling is never shortened.
//
// The opener mounts the sheet afresh each time it opens, so it starts from the
// record as it is then, and keeps that as what the boxes are compared with.

const NAME_LABELS = { first: "First name", middle: "Middle name", last: "Last name", student: "Student’s name", father: "Father’s name" }
const LAST_NAME_LABELS = { group: "Student’s last name", last: "Father’s last name", middle: "Father’s middle name" }

type Typed = { first: string; ff: string; fm: string; fl: string }

const typedOf = (n: StudentName): Typed => ({ first: clean(n.firstName), ff: clean(n.fatherFirst), fm: clean(n.fatherMiddle), fl: clean(n.fatherLast) })
const fatherOf = (t: Typed) => [t.ff, t.fm, t.fl].filter(Boolean).join(" ")
const hasAllFour = (t: Typed) => t.first !== "" && t.ff !== "" && t.fm !== "" && t.fl !== ""
const pickedLastOf = (fm: string, fl: string, from: LastNameFrom) => (from === "father_middle" ? fm : fl)

export type NameBusy = false | "saving" | "refreshing"

export function NameSheet({
  leadId,
  studentName,
  father,
  lastNameFrom,
  open,
  onOpenChange,
  onBusy,
}: {
  leadId: string
  studentName: string
  father: string | null
  lastNameFrom: LastNameFrom | null
  open: boolean
  onOpenChange: (open: boolean) => void
  // Told while a save or its refresh runs, so the opener keeps this sheet and opens no other from stale props.
  onBusy?: (busy: NameBusy) => void
}) {
  const router = useRouter()
  // The record as the sheet opened, and the boxes it gave.
  const [opened] = useState(() => {
    const initialFrom: LastNameFrom = lastNameFrom === "father_middle" ? "father_middle" : "father_last"
    return { studentName, father, lastNameFrom, initialFrom, parts: nameParts(studentName, father, lastNameFrom) }
  })
  const [name, setName] = useState<StudentName>(opened.parts)
  const [from, setFrom] = useState<LastNameFrom>(opened.initialFrom)
  const [touched, setTouched] = useState(false)
  const [bad, setBad] = useState<string | null>(null)
  const [refreshing, startRefresh] = useTransition()
  const errorId = useId()

  const close = () => onOpenChange(false)
  const named = useNameSave({
    leadId,
    studentName,
    onSaved: (message) => {
      close()
      toast(message, { tone: "good" })
      startRefresh(() => router.refresh())
    },
    onRefused: setBad,
  })
  const { pending, ask } = named
  useEffect(() => {
    onBusy?.(pending ? "saving" : refreshing ? "refreshing" : false)
  }, [onBusy, pending, refreshing])

  // The sheet turning to its step, or back: focus goes to the new title, as on opening.
  const stepShown = ask !== null
  const wasStep = useRef(stepShown)
  useEffect(() => {
    if (wasStep.current === stepShown) return
    wasStep.current = stepShown
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(".kit-sheet:not([data-ending-style]) .kit-sheet-title")?.focus())
    return () => cancelAnimationFrame(frame)
  }, [stepShown])

  const fatherChanged = (t: Typed) => norm(fatherOf(t)) !== norm(opened.father)
  const samePicked = (ff: string, fm: string, fl: string, nextFrom: LastNameFrom) =>
    nextFrom === opened.initialFrom &&
    norm(ff) === norm(opened.parts.fatherFirst) &&
    norm(pickedLastOf(fm, fl, nextFrom)) === norm(pickedLastOf(opened.parts.fatherMiddle, opened.parts.fatherLast, opened.initialFrom))

  // The student's full name for these parts: when the choice and the father parts used in the
  // student's name did not change, keep the stored rest of the student's name so a two-word last
  // name or an imported spelling is never shortened or rewritten. Under `father_middle`, when the
  // student's own name changes on a mismatched record, rebuild from the boxes so `last_name_from`
  // is kept rather than silently cleared to null.
  const fullNameOf = (t: Typed, nextFrom: LastNameFrom) => {
    if (samePicked(t.ff, t.fm, t.fl, nextFrom)) {
      if (norm(t.first) === norm(opened.parts.firstName)) return opened.studentName
      const kept = withOwnName(opened.studentName, opened.parts.firstName, t.first)
      const rebuilt = studentNameOf(t.first, t.ff, pickedLastOf(t.fm, t.fl, nextFrom))
      if (kept && (opened.lastNameFrom !== "father_middle" || !hasAllFour(t) || norm(kept) === norm(rebuilt))) {
        return kept
      }
    }
    return studentNameOf(t.first, t.ff, pickedLastOf(t.fm, t.fl, nextFrom))
  }

  // Sends the parts when preserving a stored choice, changing the choice or changing the father's
  // name (all four parts present and building `built`); otherwise the one-box name, with the
  // father's name only when it changed, so a legacy or two-word name is kept as stored.
  const changeFor = (t: Typed, nextFrom: LastNameFrom, built: string): NameChangeInput => {
    const changed = fatherChanged(t)
    const wantsParts = opened.lastNameFrom !== null || nextFrom !== opened.initialFrom || changed
    if (wantsParts && hasAllFour(t) && norm(built) === norm(studentNameOf(t.first, t.ff, pickedLastOf(t.fm, t.fl, nextFrom)))) {
      return { kind: "parts", firstName: t.first, fatherFirst: t.ff, fatherMiddle: t.fm, fatherLast: t.fl, lastNameFrom: nextFrom, fatherBefore: opened.father }
    }
    return { kind: "full", fullName: built, ...(changed ? { fatherFullName: fatherOf(t) } : {}), fatherBefore: opened.father }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const typed = typedOf(name)
    const changed = fatherChanged(typed)
    const choiceChanged = from !== opened.initialFrom
    // All three of the father's names are required when his name or the last-name choice changes.
    if (typed.first === "" || ((changed || choiceChanged) && !hasAllFour(typed))) {
      return setBad("Type the student’s name and all three of the father’s names.")
    }
    const built = fullNameOf(typed, from)
    if (!touched || (!changed && norm(built) === norm(opened.studentName) && !choiceChanged)) {
      close()
      toast("Nothing changed.")
      return
    }
    setBad(null)
    named.save(changeFor(typed, from, built), "Name saved.")
  }

  const draft = typedOf(name)
  const needsFatherParts = fatherChanged(draft) || from !== opened.initialFrom
  const full = draft.first ? fullNameOf(draft, from) : ""
  const formId = `${errorId}-form`

  if (ask) {
    return (
      <Sheet
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : (named.close(), close()))}
        busy={pending}
        placement="centre"
        title={stepTitle(ask)}
        closeLabel="Close"
        onBack={named.back}
        backLabel="Back to the name"
        foot={
          <Button size="wide" chevron pending={pending} onClick={named.saveStep}>
            {pending ? "Saving…" : "Save"}
          </Button>
        }
      >
        {named.step}
      </Sheet>
    )
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      busy={pending}
      placement="centre"
      title="Change the name"
      hint="As it is on the birth certificate."
      closeLabel="Close"
      foot={
        <Button type="submit" form={formId} size="wide" chevron pending={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      }
    >
      <FieldStack as="form" id={formId} noValidate onSubmit={submit}>
        <LockedFields locked={pending}>
          <FieldStack>
            <StudentNameBoxes
              id={`${leadId}-name`}
              labels={NAME_LABELS}
              value={name}
              maxLength={60}
              disabled={pending}
              invalid={
                bad
                  ? {
                      firstName: !name.firstName.trim(),
                      fatherFirst: needsFatherParts && !name.fatherFirst.trim(),
                      fatherMiddle: needsFatherParts && !name.fatherMiddle.trim(),
                      fatherLast: needsFatherParts && !name.fatherLast.trim(),
                    }
                  : undefined
              }
              aria-describedby={bad ? errorId : undefined}
              onChange={(next) => {
                setName(next)
                setTouched(true)
                setBad(null)
              }}
            />
            <LastNameChoice
              name={`${leadId}-last-name`}
              father={name}
              value={from}
              labels={LAST_NAME_LABELS}
              onChange={(next) => {
                setFrom(next)
                setTouched(true)
                setBad(null)
              }}
            />
          </FieldStack>
        </LockedFields>
        <LiveName label="Student’s full name:" name={full} />
        <FieldError id={errorId} message={bad ?? undefined} />
      </FieldStack>
    </Sheet>
  )
}
