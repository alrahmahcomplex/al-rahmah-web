"use client"

import type { MouseEvent } from "react"

import { RoundButtonLink } from "./button"
import { useGoBack } from "./use-came-from-app"

export type BackButtonProps = {
  /** Where Back goes when there is no page of the app before this one in the tab. */
  fallback: string
  /** The button's name, "Back" by default. */
  label?: string
  /** Counts only a page before it under this path, such as "/staff" (useCameFromApp). */
  within?: string
  /** Query keys that are this page's own steps: Back passes the entries that differ only in them. `["tab"]` by default (the kit's Tabs); `[]` steps once. */
  pageParams?: readonly string[]
  size?: 44 | 40 | 36
  className?: string
  /** Shows one case whatever the tab holds, for the design site's examples. */
  cameFromApp?: boolean
  /** Runs in place of going anywhere, for the design site's examples and the agents' top bar. */
  onBack?: () => void
}

/**
 * The Round Back (#514): a link to `fallback` that returns to the page before
 * it instead, as the browser's back arrow does, when that page is one of the
 * app's in this tab. Opened directly (a link from WhatsApp, a bookmark, a new
 * tab), it follows the link. Drawn on the server as the link, so it works
 * before the page's script runs, and a middle click or Ctrl+click opens the
 * fallback in a new tab.
 */
export function BackButton({ fallback, label = "Back", within, pageParams, size = 40, className, cameFromApp, onBack }: BackButtonProps) {
  const back = useGoBack({ within, cameFromApp, pageParams })
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (onBack) {
      event.preventDefault()
      onBack()
      return
    }
    if (!back.cameFromApp) return
    event.preventDefault()
    back.goBack()
  }
  return <RoundButtonLink href={fallback} icon="back" label={label} size={size} className={className} onClick={onClick} />
}
