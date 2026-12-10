"use client"

import { ContinuePill } from "@/components/guided-form"
import { ClassPicker, IconList, Saving, Sheet } from "@/components/kit"
import { tzs } from "@/lib/format"

import type { FormCopy } from "./copy"

// The sheets on the Admission form, both the kit Sheet (step 1, Q1 A):
// every class, by level, and the limited-time offer.

const LEVELS = [
  { id: "nursery", classes: ["DAY CARE", "KG 1", "KG 2"] },
  { id: "primary", classes: ["STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7"] },
  { id: "secondary", classes: ["FORM 1", "FORM 2", "FORM 3", "FORM 4"] },
] as const

/** Every class in three levels (the kit ClassPicker in the kit Sheet). One tap on a class answers and closes. */
export function ClassSheet({ copy, open, picked, onPick, onClose }: { copy: FormCopy; open: boolean; picked: string; onPick: (className: string) => void; onClose: () => void }) {
  const levels = LEVELS.map((level) => ({ label: copy.classGroups[level.id], classes: level.classes }))
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} placement="centre" title={copy.sheetTitle} closeLabel={copy.close}>
      <ClassPicker label={copy.levelsLabel} levels={levels} picked={picked || null} defaultLevel={1} onPick={onPick} />
    </Sheet>
  )
}

/**
 * The limited-time offer: what the family saves, that the discount can be
 * withdrawn, the application count when it is shown, and to come this week.
 */
export function OfferSheet({
  copy,
  open,
  onClose,
  discountEach,
  students,
  applications,
}: {
  copy: FormCopy
  open: boolean
  onClose: () => void
  discountEach: number
  students: number
  // Already passed through shownApplicationCount: null leaves the line out.
  applications: string | null
}) {
  const words = copy.sheetOffer
  const reasons = [
    { key: "limited", icon: "clock" as const, text: words.limited(tzs(discountEach)) },
    { key: "withdrawn", icon: "alert" as const, text: words.withdrawn },
    ...(applications ? [{ key: "applications", icon: "user" as const, text: words.applications(applications) }] : []),
    { key: "bring", icon: "calendar" as const, text: words.bring(students) },
  ]
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} placement="centre" title={words.title} closeLabel={copy.close}>
      <Saving label={words.saved} amount={tzs(discountEach * students)} />
      <IconList items={reasons} />
      <ContinuePill onClick={onClose}>{words.ok}</ContinuePill>
    </Sheet>
  )
}
