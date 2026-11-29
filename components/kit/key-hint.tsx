import { Fragment, type ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./key-hint.css"

// Keys drawn as small keycaps (top bar search, prototype KiK2z8WYtqW3ujuhKijF5u
// v5): white, the strong line, a 2px bottom edge so each reads as a key.

export type KeyCapProps = {
  children: ReactNode
  /** A set 1 icon before the words, such as `shift`. */
  icon?: IconName
  /** `small` is the 20px key under the search results; the hint's keys are 22px. */
  size?: "small"
  className?: string
}

/** One key: 22px tall with 6px corners, Geist 600 11px. */
export function KeyCap({ children, icon, size, className }: KeyCapProps) {
  return (
    <kbd className={cn("kit-key", className)} data-size={size}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </kbd>
  )
}

export type KeyHintKey = { label: string; icon?: IconName }

/**
 * A shortcut at rest, as keycaps joined by "+": [⇧ Shift] + [S]. Decorative
 * (aria-hidden): the control it belongs to names its shortcut with
 * aria-keyshortcuts.
 */
export function KeyHint({ keys, className }: { keys: readonly KeyHintKey[]; className?: string }) {
  return (
    <span className={cn("kit-keyhint", className)} aria-hidden="true">
      {keys.map((key, i) => (
        <Fragment key={key.label}>
          {i > 0 && <i>+</i>}
          <KeyCap icon={key.icon}>{key.label}</KeyCap>
        </Fragment>
      ))}
    </span>
  )
}
