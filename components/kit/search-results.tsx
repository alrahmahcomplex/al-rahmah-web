"use client"

import Link from "next/link"
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import { KeyCap } from "./key-hint"
import "./kit.css"
import "./search-results.css"
import { EmptyState } from "./states"

// The results under the top bar search (prototype KiK2z8WYtqW3ujuhKijF5u v5):
// a popover of groups, one per page, each with its head, its rows and "Show N
// more", and the keys under them. It draws what it is given; the search box
// owns the text, the keyboard and where the panel sits. The box is a
// combobox: it keeps the focus, names this listbox in aria-controls and the
// active row in aria-activedescendant.

export type SearchResultRow = {
  /** The row's element id, for aria-activedescendant; unique on the page. */
  id: string
  /** The page's set 1 icon, in the 36px Lavender Whisper disc. */
  icon: IconName
  title: ReactNode
  /** One quiet line under the title. */
  caption: ReactNode
  /** The page's own tag or chips, at the row's end. */
  trailing?: ReactNode
}

export type SearchResultGroup = {
  key: string
  /** The page's name. The head reads "Applicants · 12". */
  title: string
  /** How many match on the page, which may be more than the rows given. */
  count: number
  /** At the head's end: a link to the page's own search, such as "Open in Applicants". The arrows reach it after the group's rows. */
  openIn?: { id: string; label: string; href: string; onFollow?: () => void }
  rows: readonly SearchResultRow[]
  /** How many more rows "Show N more" opens; none when 0. The arrows reach it after the rows, by `moreId`. */
  more?: number
  moreId?: string
  onMore?: () => void
}

export type SearchResultsWords = {
  label: string
  waiting: string
  more: (count: number) => string
  move: string
  open: string
  close: string
}

const WORDS: SearchResultsWords = {
  label: "Search results",
  waiting: "Searching…",
  more: (count) => `Show ${count} more`,
  move: "move",
  open: "open",
  close: "close",
}

export type SearchResultsProps = {
  /** The listbox's id, which the search box names in aria-controls. */
  id: string
  /** `results` draws the groups; `waiting` the first search's line; `empty` and `failed` the kit EmptyState, `empty` with `emptyAction` when given. */
  state: "results" | "waiting" | "empty" | "failed"
  groups?: readonly SearchResultGroup[]
  /** The row, "Show N more" or "Open in …" the keyboard or the pointer is on, by id. */
  activeId?: string | null
  onPick?: (row: SearchResultRow) => void
  /** The pointer moved onto a row, a "Show N more" or an "Open in …", by id. */
  onPoint?: (id: string) => void
  /** The empty or failed state's title and hint. */
  emptyTitle?: ReactNode
  emptyHint?: ReactNode
  /** The empty state's one action, such as "Open the record". A press on it keeps the focus in the search box. */
  emptyAction?: ReactNode
  /** The ↑ ↓ Enter Esc line under the results. `"wide"` shows it only above 860px, where there is a keyboard. */
  keys?: boolean | "wide"
  /** A row's trailing tag. False hides it at 860px and under, where there is no room for it. */
  trailingOnPhone?: boolean
  /** Straight under its own search box, as wide as it, 8px down. The box and the results share a wrapper with `position: relative`. */
  under?: boolean
  words?: Partial<SearchResultsWords>
  className?: string
  style?: CSSProperties
  ref?: Ref<HTMLDivElement>
}

/**
 * The search results popover: 22px corners, the lift shadow. A row is the
 * page's icon in a Lavender Whisper disc, the name in Geist 600, one quiet
 * line and the page's tag; the active row takes the Whisper fill and its
 * icon's detail turns orange. "Show N more" and "Open in …" are options too,
 * so the arrows reach them. A press inside keeps the focus in the search box.
 */
export function SearchResults({
  id,
  state,
  groups = [],
  activeId,
  onPick,
  onPoint,
  emptyTitle,
  emptyHint,
  emptyAction,
  keys = true,
  trailingOnPhone = true,
  under = false,
  words: given,
  className,
  style,
  ref,
}: SearchResultsProps) {
  const words = { ...WORDS, ...given }
  const bodyRef = useRef<HTMLDivElement>(null)

  // The active row stays in view as the arrows move, with 8px of space above
  // and below, and only the list scrolls: the page never moves.
  useEffect(() => {
    const body = bodyRef.current
    const row = activeId ? document.getElementById(activeId) : null
    if (!body || !row || !body.contains(row)) return
    const top = row.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientTop + body.scrollTop
    const bottom = top + row.offsetHeight
    if (top < body.scrollTop) body.scrollTop = top - 8
    else if (bottom > body.scrollTop + body.clientHeight) body.scrollTop = bottom - body.clientHeight + 8
  }, [activeId])

  return (
    <div
      ref={ref}
      className={cn("kit-sr", className)}
      style={style}
      data-keys={keys === "wide" ? "wide" : undefined}
      data-phone-end={trailingOnPhone ? undefined : "hide"}
      data-under={under ? "" : undefined}
      onMouseDown={(event) => event.preventDefault()}
    >
      {/* A listbox only while it holds rows; the waiting and empty lines are status messages. */}
      <div ref={bodyRef} className="kit-sr-body" role={state === "results" ? "listbox" : undefined} id={id} aria-label={state === "results" ? words.label : undefined}>
        {state === "waiting" && (
          <p role="status" className="kit-sr-wait">
            <span className="kit-sr-spin" aria-hidden="true" />
            {words.waiting}
          </p>
        )}
        {(state === "empty" || state === "failed") && (
          <div role="status">
            <EmptyState illustration={state === "failed" ? "oops" : "search"} title={emptyTitle} hint={emptyHint} action={state === "empty" ? emptyAction : undefined} />
          </div>
        )}
        {state === "results" &&
          groups.map((group) => (
            <div key={group.key} role="group" aria-label={group.title} className="kit-sr-group">
              <div className="kit-sr-h" role="presentation">
                <p>
                  {group.title} · {group.count}
                </p>
                {group.openIn && (
                  <Link
                    id={group.openIn.id}
                    href={group.openIn.href}
                    role="option"
                    aria-selected={group.openIn.id === activeId}
                    tabIndex={-1}
                    className="kit-link kit-sr-in"
                    data-on={group.openIn.id === activeId ? "" : undefined}
                    onClick={group.openIn.onFollow}
                    onMouseMove={() => group.openIn && group.openIn.id !== activeId && onPoint?.(group.openIn.id)}
                  >
                    {group.openIn.label}
                  </Link>
                )}
              </div>
              {group.rows.map((row) => (
                <div
                  key={row.id}
                  id={row.id}
                  role="option"
                  aria-selected={row.id === activeId}
                  className="kit-sr-row"
                  data-icon-host=""
                  data-on={row.id === activeId ? "" : undefined}
                  onClick={() => onPick?.(row)}
                  onMouseMove={() => row.id !== activeId && onPoint?.(row.id)}
                >
                  <span className="kit-row-disc">
                    <Icon name={row.icon} size={18} />
                  </span>
                  <span className="kit-sr-txt">
                    <b>{row.title}</b>
                    <small>{row.caption}</small>
                  </span>
                  {row.trailing && <span className="kit-sr-end">{row.trailing}</span>}
                </div>
              ))}
              {!!group.more && group.more > 0 && (
                <div
                  id={group.moreId}
                  role="option"
                  aria-selected={!!group.moreId && group.moreId === activeId}
                  className="kit-sr-more"
                  data-icon-host=""
                  data-on={group.moreId && group.moreId === activeId ? "" : undefined}
                  onClick={group.onMore}
                  onMouseMove={() => group.moreId && group.moreId !== activeId && onPoint?.(group.moreId)}
                >
                  <Icon name="down" size={16} />
                  {words.more(group.more)}
                </div>
              )}
            </div>
          ))}
      </div>
      {keys && state === "results" && groups.length > 0 && (
        <div className="kit-sr-foot" aria-hidden="true">
          <span>
            <KeyCap size="small">↑</KeyCap>
            <KeyCap size="small">↓</KeyCap>
            {words.move}
          </span>
          <span>
            <KeyCap size="small">Enter</KeyCap>
            {words.open}
          </span>
          <span>
            <KeyCap size="small">Esc</KeyCap>
            {words.close}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * The search box's keys over its results: ↑ and ↓ move the active option,
 * round from the last to the first; Esc empties the box, and on an empty box
 * leaves it. `options` is how many the arrows move through, 0 while the
 * results are closed. Enter stays with the box: it opens the active option,
 * or its form sends.
 */
export function searchBoxKey(
  event: KeyboardEvent<HTMLInputElement>,
  box: { options: number; active: number; onMove: (index: number) => void; typed: boolean; onClear: () => void },
) {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault()
    if (box.options === 0) return
    const step = event.key === "ArrowDown" ? 1 : -1
    box.onMove((box.active + step + box.options) % box.options)
  } else if (event.key === "Escape") {
    event.preventDefault()
    if (box.typed) box.onClear()
    else event.currentTarget.blur()
  }
}
