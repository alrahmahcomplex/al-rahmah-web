"use client"

import Link from "next/link"
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"
import "./picked.css"

export type TabLink = {
  /** The tab's words. A count is part of them, as text: "Active (12)". */
  label: ReactNode
  href: string
}

const MOVES: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
}

const trackStyle = (n: number, i: number) => ({ "--n": n, "--i": Math.max(i, 0) }) as CSSProperties

/**
 * Tabs C, the sliding track (prototype v38): equal tabs on a Lavender Whisper
 * track, the current one white on an indigo pill that slides to it. Each tab
 * is a link to a page or a search param, so it works without JavaScript; the
 * current one is marked aria-current="page". The pill moves on the click,
 * before the page arrives. Left and Right arrows, Home and End move between
 * the tabs.
 */
export function Tabs({
  label,
  tabs,
  current,
  scroll,
  scrolls,
  short,
  className,
  children,
}: {
  /** Names the nav for a screen reader, such as "Application sections". */
  label: string
  tabs: TabLink[]
  /** The href of the tab on screen, or null when none is. */
  current: string | null
  /** Passed to each Link; false keeps the page where it is when a tab only changes a section. */
  scroll?: boolean
  /** Keeps every tab at least 56px wide, so a year shows whole, and lets the track scroll sideways when they don't fit, as WhatsApp groups' saved years. */
  scrolls?: boolean
  /** At most 420px wide, for a row of a few tabs that would stretch too far: a current student's three tabs, WhatsApp groups' saved years. */
  short?: boolean
  className?: string
  /** Follows the track inside the nav, such as a Clear search link. */
  children?: ReactNode
}) {
  // The pill goes to the clicked tab at once. Any new `current` (the page arriving, or the
  // browser's Back) wins over the click.
  const [clicked, setClicked] = useState<string | null>(null)
  const [seen, setSeen] = useState(current)
  if (current !== seen) {
    setSeen(current)
    setClicked(null)
  }
  const at = tabs.findIndex((tab) => tab.href === (clicked ?? current))
  const links = useRef<(HTMLAnchorElement | null)[]>([])
  const nav = useRef<HTMLElement>(null)

  // A scrolling track brings the chosen tab into view, without moving the page.
  useEffect(() => {
    const box = nav.current
    const tab = links.current[at]
    if (!scrolls || !box || !tab) return
    const left = tab.offsetLeft - box.clientWidth / 2 + tab.offsetWidth / 2
    box.scrollLeft = Math.max(0, left)
  }, [scrolls, at])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVES[event.key]
    const from = links.current.findIndex((link) => link === document.activeElement)
    if (!move || from < 0) return
    event.preventDefault()
    links.current[move(from, tabs.length)]?.focus()
  }

  return (
    <nav ref={nav} aria-label={label} className={cn("kit-tabs", className)} data-scrolls={scrolls ? "" : undefined} data-short={short ? "" : undefined}>
      <div className="kit-track" style={trackStyle(tabs.length, at)} onKeyDown={onKeyDown}>
        {at >= 0 && <span className="kit-track-pill" aria-hidden="true" />}
        {tabs.map((tab, i) => (
          <Link
            key={tab.href}
            ref={(el) => {
              links.current[i] = el
            }}
            href={tab.href}
            scroll={scroll}
            aria-current={tab.href === current ? "page" : undefined}
            data-on={i === at ? "" : undefined}
            className="kit-track-tab kit-num"
            onClick={(event) => {
              // A link opened in a new tab leaves this page where it is.
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) setClicked(tab.href)
            }}
          >
            <span>{tab.label}</span>
          </Link>
        ))}
      </div>
      {children}
    </nav>
  )
}

export type TabPane<V extends string = string> = {
  value: V
  label: ReactNode
  /** What shows under the track while this tab is chosen. */
  panel: ReactNode
}

/**
 * The sliding track for sections inside one screen, such as Home's charts: a
 * tablist whose chosen tab shows its panel below. Left and Right arrows, Home
 * and End choose a tab and move to it; Tab then goes into the panel.
 */
export function TabSwitch<V extends string>({
  label,
  tabs,
  value: valueProp,
  defaultValue,
  onChange,
  fill,
  compact,
  className,
}: {
  /** Names the tablist, such as "Charts". */
  label: string
  tabs: TabPane<V>[]
  value?: V
  defaultValue?: V
  onChange?: (value: V) => void
  /** Takes the height left in a column card: the track keeps its own height and the panel grows, as on Home's chart. */
  fill?: boolean
  /** In a container 520px wide or less, 11.5px tabs with 2px sides, so five tabs fit a phone. */
  compact?: boolean
  className?: string
}) {
  const [own, setOwn] = useState<V | undefined>(defaultValue ?? tabs[0]?.value)
  const value = valueProp ?? own
  const at = Math.max(
    tabs.findIndex((tab) => tab.value === value),
    0,
  )
  const base = useId()
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  const choose = (i: number) => {
    const next = tabs[i].value
    if (valueProp === undefined) setOwn(next)
    if (next !== value) onChange?.(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVES[event.key]
    if (!move) return
    event.preventDefault()
    const i = move(at, tabs.length)
    choose(i)
    buttons.current[i]?.focus()
  }

  const shown = tabs[at]
  return (
    <div className={className} data-tabs-fill={fill ? "" : undefined} data-tabs-compact={compact ? "" : undefined}>
      <div role="tablist" aria-label={label} className="kit-track" style={trackStyle(tabs.length, at)} onKeyDown={onKeyDown}>
        <span className="kit-track-pill" aria-hidden="true" />
        {tabs.map((tab, i) => (
          <button
            key={tab.value}
            ref={(el) => {
              buttons.current[i] = el
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${i}`}
            aria-controls={`${base}-panel`}
            aria-selected={i === at}
            data-on={i === at ? "" : undefined}
            tabIndex={i === at ? 0 : -1}
            className="kit-track-tab kit-num"
            onClick={() => choose(i)}
          >
            <span>{tab.label}</span>
          </button>
        ))}
      </div>
      {shown && (
        <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${at}`} tabIndex={0} className="kit-tabpanel">
          {shown.panel}
        </div>
      )}
    </div>
  )
}
