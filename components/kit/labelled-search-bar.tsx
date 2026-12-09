"use client"

import type { ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"

import "./kit.css"
import "./list-tools.css"
import "./labelled-search-bar.css"

// A big round search bar with its name on the left and one action on the right
// (Home's Check in a family, prototype TP1NeoihcdmrhDAmnuuPXY v1). The field
// goes in as children: a compact kit Field, which the bar strips of its own
// frame. The bar lights up while anything in it has focus.

export type LabelledSearchBarProps = {
  /** The icon before the name, in indigo. */
  icon: IconName
  /** The bar's name, shown from 861px; on a phone only the icon stays. */
  label: string
  /** The field: a compact kit `Field`. */
  children: ReactNode
  /** One small button at the right end, such as Find the family. */
  action: ReactNode
  /** Shows the round Clear inside the field while it holds text. */
  clearable?: boolean
  onClear?: () => void
  clearLabel?: string
}

export function LabelledSearchBar({ icon, label, children, action, clearable = false, onClear, clearLabel = "Clear the search" }: LabelledSearchBarProps) {
  return (
    <div className="kit-lsbar">
      <span className="kit-lsbar-l" aria-hidden="true">
        <Icon name={icon} size={18} />
        <b>{label}</b>
      </span>
      <div className="kit-lsbar-q">
        {children}
        {clearable && (
          <button
            type="button"
            className="kit-search-x kit-lsbar-x"
            aria-label={clearLabel}
            data-icon-host=""
            // A press keeps the focus in the field.
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClear}
          >
            <Icon name="x" size={16} />
          </button>
        )}
      </div>
      {action}
    </div>
  )
}
