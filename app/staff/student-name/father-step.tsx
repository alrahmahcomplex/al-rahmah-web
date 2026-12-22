"use client"

import { useRef, useState, useTransition } from "react"

import { ChoiceTiles, FieldError, FieldStack, NamePair, toast } from "@/components/kit"
import { SAVE_LOST } from "@/lib/save"
import type { FatherChoice, NameSibling } from "@/lib/services/student-name"

import { saveName, type NameChangeInput } from "./actions"
import type { NameSaveOutcome } from "./outcome"

// The name sheet's sibling step (#797, prototype v10): when a father's-name
// change reaches a student whose siblings hold the old name, the centre sheet
// asks where the new name goes. The Family page's name sheet turns into it;
// the record's father form opens it on its own (lead, 2026-12-22).

export const NOTHING_SAVED = "Nothing saved. The father’s name is as it was."
const PICK = "Pick where the new name goes."

const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? name
const andList = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? ""))

export type FatherAsk = {
  // The student's first name, the new father's name, and the siblings holding the old one.
  first: string
  father: string
  siblings: NameSibling[]
  // The change to send again with the choice.
  change: NameChangeInput
  // This Sibling request's id, the same on every retry.
  requestId: string
}

const othersOf = (ask: FatherAsk) => andList(ask.siblings.map((s) => firstOf(s.studentName)))

export const stepTitle = (ask: FatherAsk) => `${ask.first} and ${othersOf(ask)} share a father`

function savedMessage(ask: FatherAsk, choice: FatherChoice, saved: Extract<NameSaveOutcome, { status: "saved" }>) {
  if (choice === "all") return `Father’s name saved for ${ask.first} and ${othersOf(ask)}.`
  if (choice === "own") return saved.leftGroup ? `Name saved. ${ask.first} is out of the sibling group.` : "Name saved."
  return saved.request === "already_pending" ? `Name saved. ${ask.first}’s Sibling request stays open.` : "Name saved. Sibling request sent: same mother."
}

async function send(leadId: string, change: NameChangeInput, choice: { fatherChoice: FatherChoice; requestId: string } | null): Promise<NameSaveOutcome> {
  try {
    return await saveName(leadId, change, choice)
  } catch {
    return { status: "refused", field: null, message: SAVE_LOST }
  }
}

// One name save and, when it asks, its step. `onSaved` gets the toast for the
// save; `onRefused` the reason a first save (before any step) was refused.
export function useNameSave({
  leadId,
  studentName,
  onSaved,
  onRefused,
}: {
  leadId: string
  studentName: string
  onSaved: (message: string) => void
  onRefused: (message: string) => void
}) {
  const [ask, setAsk] = useState<FatherAsk | null>(null)
  const [picked, setPicked] = useState<FatherChoice | null>(null)
  const [stepError, setStepError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  // One save at a time: a second press lands before `pending` shows.
  const saving = useRef(false)
  const first = firstOf(studentName)

  function run(work: () => Promise<void>) {
    if (saving.current) return
    saving.current = true
    startTransition(async () => {
      try {
        await work()
      } finally {
        saving.current = false
      }
    })
  }

  // The first save: `plain` is the toast when no step is needed.
  function save(change: NameChangeInput, plain: string) {
    run(async () => {
      const outcome = await send(leadId, change, null)
      if (outcome.status === "saved") return onSaved(outcome.leftGroup ? `Name saved. ${first} is out of the sibling group.` : plain)
      if (outcome.status === "refused") return onRefused(outcome.message)
      setPicked(null)
      setStepError(null)
      setAsk({ first, father: outcome.father, siblings: outcome.siblings, change, requestId: crypto.randomUUID() })
    })
  }

  function saveStep() {
    if (!ask) return
    if (!picked) return setStepError(PICK)
    const choice = picked
    run(async () => {
      const outcome = await send(leadId, ask.change, { fatherChoice: choice, requestId: ask.requestId })
      if (outcome.status === "saved") {
        setAsk(null)
        return onSaved(savedMessage(ask, choice, outcome))
      }
      setStepError(outcome.status === "refused" ? outcome.message : "The sibling group changed. Reload the page and try again.")
    })
  }

  return {
    ask,
    pending,
    save,
    saveStep,
    // Back to the names, with what was typed kept.
    back: () => !pending && setAsk(null),
    // Closing the step saves nothing.
    close: () => {
      if (pending) return
      setAsk(null)
      toast(NOTHING_SAVED)
    },
    step: ask && (
      <FatherStepBody
        ask={ask}
        value={picked}
        error={stepError}
        onChange={(value) => {
          setPicked(value)
          setStepError(null)
        }}
      />
    ),
  }
}

function FatherStepBody({ ask, value, error, onChange }: { ask: FatherAsk; value: FatherChoice | null; error: string | null; onChange: (value: FatherChoice) => void }) {
  const names = ask.siblings.map((s) => firstOf(s.studentName))
  const others = andList(names)
  const theirs = ask.siblings[0]?.fatherFullName ?? ""
  const keeps = names.length > 1 ? "keep" : "keeps"
  const all = ask.siblings.length + 1
  const errorId = `${ask.requestId}-error`
  return (
    <FieldStack>
      <NamePair a={{ label: "New name", name: ask.father }} b={{ label: `On ${others}’s ${names.length > 1 ? "records" : "record"}`, name: theirs }} />
      <ChoiceTiles
        name={`${ask.requestId}-father-choice`}
        legend={<span className="sr-only">Where the new name goes</span>}
        describedBy={error ? errorId : undefined}
        value={value}
        onChange={(next) => onChange(next as FatherChoice)}
        options={[
          { value: "all", label: all > 2 ? `Change it for all ${all}` : "Change it for both", description: `${ask.first} and ${others} get ${ask.father}.` },
          {
            value: "own",
            label: `Change it for ${ask.first} only`,
            description: `${others} ${keeps} ${theirs}. ${ask.first} leaves the sibling group until a Sibling request is granted.`,
          },
          {
            value: "request",
            label: `Change it for ${ask.first} and send a Sibling request`,
            description: `${others} ${keeps} ${theirs}. The request goes to the Admissions Manager: same mother.`,
          },
        ]}
      />
      <FieldError id={errorId} message={error ?? undefined} />
    </FieldStack>
  )
}
