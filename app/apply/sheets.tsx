"use client"

import { CalendarDays, CircleAlert, Clock, User } from "lucide-react"

import { BottomSheet, ContinuePill, Hint, NoticeBox } from "@/components/guided-form"
import { ClassPicker, Sheet } from "@/components/kit"
import { tzs } from "@/lib/format"

import type { FormCopy } from "./copy"

// The bottom sheets on the Admission form: every class, by level, and the
// limited-time offer.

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
  const icon = "mt-0.5 size-5 flex-none text-orange-700"
  return (
    <BottomSheet open={open} onClose={onClose} title={words.title} closeLabel={copy.close}>
      <p className="m-0 mb-3.5 rounded-[20px] bg-[#eefbf3] px-4 py-3.5 text-center text-base font-semibold text-[#0b5a2d]">
        {words.saved}
        <b className="block font-exo text-[26px] font-extrabold text-[#0f7a3d] italic">{tzs(discountEach * students)}</b>
      </p>
      <ul className="m-0 mb-[18px] flex list-none flex-col gap-3 p-0">
        <li className="flex items-start gap-3 text-[15px] leading-[1.45] text-slate-800">
          <Clock className={icon} aria-hidden />
          <span>{words.limited(tzs(discountEach))}</span>
        </li>
        <li className="flex items-start gap-3 text-[15px] leading-[1.45] text-slate-800">
          <CircleAlert className={icon} aria-hidden />
          <span>{words.withdrawn}</span>
        </li>
        {applications && (
          <li className="flex items-start gap-3 text-[15px] leading-[1.45] text-slate-800">
            <User className={icon} aria-hidden />
            <span>{words.applications(applications)}</span>
          </li>
        )}
        <li className="flex items-start gap-3 text-[15px] leading-[1.45] text-slate-800">
          <CalendarDays className={icon} aria-hidden />
          <span>{words.bring(students)}</span>
        </li>
      </ul>
      <ContinuePill onClick={onClose}>{words.ok}</ContinuePill>
    </BottomSheet>
  )
}

/**
 * Start over on a form with answers (prototype v38): it asks first, with the
 * outlined red "Yes, clear the form" and "No, keep my answers".
 */
export function StartOverSheet({ copy, open, onClose, onClear }: { copy: FormCopy; open: boolean; onClose: () => void; onClear: () => void }) {
  const words = copy.startOverSheet
  return (
    <BottomSheet open={open} onClose={onClose} title={words.title} closeLabel={words.close}>
      <div className="flex flex-col gap-3">
        <Hint>{words.body}</Hint>
        <NoticeBox tone="bad">{words.warning}</NoticeBox>
        <button
          type="button"
          className="inline-flex min-h-13 w-full items-center justify-center rounded-full border-[1.5px] border-[#c81e1e] bg-white px-6 font-exo text-lg font-semibold text-[#c81e1e] italic outline-none hover:bg-red-50 focus-visible:ring-3 focus-visible:ring-red-700/70 active:scale-[0.97]"
          onClick={onClear}
        >
          {words.yes}
        </button>
        <ContinuePill variant="ghost" onClick={onClose}>
          {words.no}
        </ContinuePill>
      </div>
    </BottomSheet>
  )
}
