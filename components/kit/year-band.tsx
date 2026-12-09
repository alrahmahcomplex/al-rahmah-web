"use client"

import type { ReactNode } from "react"

import { Icon } from "@/components/icons"

import { TextLink } from "./button"

import "./kit.css"

/**
 * The joining-year band over a class question (#508 step 2): Lavender Whisper,
 * the calendar icon, the year line in Indigo Night ("Joining in **2027**") and
 * Change Year on the right, a 44px tap target. It wraps, centred, under 380px.
 * Register students and the Admission form; the year choices open under it.
 */
export function YearBand({
  id,
  children,
  changeLabel,
  open,
  controls,
  onChange,
}: {
  /** The year line's id; Change Year is described by it. */
  id: string
  /** The year line, the year in bold: `Joining in <b>2027</b>`. */
  children: ReactNode
  changeLabel: ReactNode
  /** Whether the year choices are open. */
  open: boolean
  /** The id of the year choices it opens. */
  controls: string
  onChange: () => void
}) {
  return (
    <div className="kit-yearband">
      <Icon name="calendar" size={20} />
      <span id={id}>{children}</span>
      <TextLink tap aria-expanded={open} aria-controls={controls} aria-describedby={id} onClick={onChange}>
        {changeLabel}
      </TextLink>
    </div>
  )
}
