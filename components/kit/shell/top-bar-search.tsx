"use client"

import { usePathname, useRouter } from "next/navigation"
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import type { IconName } from "@/components/icons"

import { SearchResults, type SearchResultGroup, type SearchResultRow, type SearchResultsWords } from "../search-results"
import { useLatestAnswer } from "../use-latest-answer"
import { useSearchShortcut } from "../use-search-shortcut"
import { TopBarSearchField } from "./top-bar"

// The top bar search, one for every site (#508 step 5; staff prototype
// KiK2z8WYtqW3ujuhKijF5u v5). Clicking the box opens nothing; the first
// letter typed opens the results, grouped, 3 a group with "Show N more". The
// site's `search` runs a short pause after the last letter. Arrows move,
// Enter opens (the first row if nothing was moved to), Esc clears and then
// leaves the box. Shift+S comes to the box from anywhere you are not typing.
// Leaving the box keeps the words and closes the results; coming back opens
// them again. Another page, or a reload, empties it.

const PAUSE_MS = 200
const SHOWN = 3
const PHONE = "(max-width: 860px)"
// The widest the results open, and how far they keep from the window's edge.
const PANEL_WIDTH = 560
const EDGE = 16

const KEYS = [{ label: "Shift", icon: "shift" as const }, { label: "S" }]

/** A row the search found: it opens `href`. `key` is unique among the answer's rows. */
export type TopBarSearchRow = { key: string; href: string; icon: IconName; title: ReactNode; caption: ReactNode; trailing?: ReactNode }

/** A group of rows, such as a page's: its head reads "Students · 12". */
export type TopBarSearchGroup = {
  key: string
  title: string
  /** How many match, which may be more than the rows given. */
  count: number
  /** "Open in Students": the page's own search, with the words typed. */
  openIn?: { label: string; href: string }
  rows: readonly TopBarSearchRow[]
}

export type TopBarSearchAnswer = { ok: true; groups: readonly TopBarSearchGroup[] } | { ok: false }

export type TopBarSearchProps = {
  /** Names the search landmark, such as "Staff app". */
  areaLabel: string
  /** The box's name for a screen reader, such as "Search the staff app". */
  label: string
  placeholder: string
  clearLabel: string
  /** Runs the search for the words typed (never empty). A throw shows as a failed search. */
  search: (query: string) => Promise<TopBarSearchAnswer>
  /** Nothing found: the title names the words, the hint says what to try. */
  emptyTitle: (query: string) => string
  emptyHint: string
  /** The search could not be run. */
  failedTitle: string
  failedHint: string
  /** The results' own words, for a site in another language. */
  words?: Partial<SearchResultsWords>
}

// One stop of the arrows: a row or an "Open in …" (both open a page), or a "Show N more".
type Item = { id: string; kind: "go"; href: string } | { id: string; kind: "more"; group: string }

const FAILED: TopBarSearchAnswer = { ok: false }

/**
 * The top bar's search box with its live results, for every site: the
 * search icon, the Shift + S key hint at rest, the round Clear × while
 * typing. Each site passes its own words and its own `search`.
 */
export function TopBarSearch({ areaLabel, label, placeholder, clearLabel, search, emptyTitle, emptyHint, failedTitle, failedHint, words }: TopBarSearchProps) {
  const router = useRouter()
  const pathname = usePathname()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const [value, setValue] = useState("")
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(0)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [place, setPlace] = useState<CSSProperties | null>(null)

  // Another page empties the box.
  const [pathFor, setPathFor] = useState(pathname)
  if (pathFor !== pathname) {
    setPathFor(pathname)
    setValue("")
    setExpanded(new Set())
    setActive(0)
  }

  const typed = value.trim()
  // Only the answer to the words in the box is shown or chosen: while the
  // next one is on its way the results wait, so Enter can't open a row of
  // the words before. An answer belongs to its page too: the same words on
  // another page are asked again.
  const answer = useLatestAnswer(`${pathFor} ${typed}`, typed !== "", () => search(typed), FAILED, PAUSE_MS)

  useSearchShortcut(inputRef)

  const open = focused && typed !== ""
  const groups = answer?.ok ? answer.groups.filter((group) => group.rows.length > 0) : []
  const state: "results" | "waiting" | "empty" | "failed" = !answer ? "waiting" : groups.length > 0 ? "results" : answer.ok ? "empty" : "failed"

  const rowId = (row: TopBarSearchRow) => `${listId}-${row.key}`
  const moreId = (group: string) => `${listId}-more-${group}`
  const openId = (group: string) => `${listId}-open-${group}`
  const visible = groups.map((group) => ({ group, rows: expanded.has(group.key) ? group.rows : group.rows.slice(0, SHOWN) }))
  // What the arrows move through: each group's rows, then its "Show N more",
  // then its "Open in …". Nothing moved to yet means the first row.
  const items: Item[] = visible.flatMap(({ group, rows }) => [
    ...rows.map((row): Item => ({ id: rowId(row), kind: "go", href: row.href })),
    ...(!expanded.has(group.key) && group.rows.length > SHOWN ? [{ id: moreId(group.key), kind: "more" as const, group: group.key }] : []),
    ...(group.openIn ? [{ id: openId(group.key), kind: "go" as const, href: group.openIn.href }] : []),
  ])
  const at = items.length > 0 ? Math.min(active, items.length - 1) : -1

  // The results sit under the box, as wide as it and at least 560px, inside the window; on a phone, the window's width.
  useLayoutEffect(() => {
    if (!open) return
    const box = boxRef.current
    if (!box) return
    const measure = () => {
      const rect = box.getBoundingClientRect()
      const phone = matchMedia(PHONE).matches
      const left = phone ? 12 : rect.left
      const width = phone ? window.innerWidth - 24 : Math.min(Math.max(rect.width, PANEL_WIDTH), window.innerWidth - left - EDGE)
      setPlace({ left, top: rect.bottom + 8, width, maxHeight: window.innerHeight - rect.bottom - 24 })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [open])

  // The active row stays in view as the arrows move (SearchResults keeps it there).
  const activeId = at >= 0 ? items[at].id : null

  function clear() {
    setValue("")
    setExpanded(new Set())
    setActive(0)
  }

  function leave() {
    clear()
    inputRef.current?.blur()
  }

  function expand(group: string) {
    setExpanded((now) => new Set(now).add(group))
  }

  // A row or an "Open in …" opens its page; "Show N more" opens the group, and
  // the arrows stay where it was, on the first row it showed.
  function choose(item: Item) {
    if (item.kind === "go") {
      leave()
      router.push(item.href)
    } else expand(item.group)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (!open || items.length === 0) return
      const step = event.key === "ArrowDown" ? 1 : -1
      setActive((at + step + items.length) % items.length)
    } else if (event.key === "Enter") {
      event.preventDefault()
      if (open && at >= 0) choose(items[at])
    } else if (event.key === "Escape") {
      event.preventDefault()
      if (value !== "") clear()
      else inputRef.current?.blur()
    }
  }

  const resultGroups: SearchResultGroup[] = visible.map(({ group, rows }) => ({
    key: group.key,
    title: group.title,
    count: group.count,
    openIn: group.openIn && { id: openId(group.key), label: group.openIn.label, href: group.openIn.href, onFollow: leave },
    rows: rows.map((row): SearchResultRow => ({ id: rowId(row), icon: row.icon, title: row.title, caption: row.caption, trailing: row.trailing })),
    more: expanded.has(group.key) ? 0 : group.rows.length - SHOWN,
    moreId: moreId(group.key),
    onMore: () => expand(group.key),
  }))
  const byId = new Map(items.map((item) => [item.id, item]))

  return (
    <TopBarSearchField
      boxRef={boxRef}
      ref={inputRef}
      areaLabel={areaLabel}
      keys={KEYS}
      focused={focused}
      clearLabel={clearLabel}
      onClear={() => {
        clear()
        inputRef.current?.focus()
      }}
      value={value}
      onChange={(event) => {
        setValue(event.target.value)
        setActive(0)
        setExpanded(new Set())
      }}
      onFocus={() => {
        setFocused(true)
        setActive(0)
      }}
      onBlur={() => setFocused(false)}
      onKeyDown={onKeyDown}
      role="combobox"
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-autocomplete="list"
      aria-activedescendant={open && activeId ? activeId : undefined}
      aria-keyshortcuts="Shift+S"
      placeholder={placeholder}
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="search"
      maxLength={100}
    >
      {open &&
        place &&
        createPortal(
          <SearchResults
            id={listId}
            state={state}
            groups={resultGroups}
            activeId={activeId}
            onPick={(row) => {
              const picked = byId.get(row.id)
              if (picked) choose(picked)
            }}
            onPoint={(id) => setActive(items.findIndex((item) => item.id === id))}
            emptyTitle={state === "failed" ? failedTitle : emptyTitle(typed)}
            emptyHint={state === "failed" ? failedHint : emptyHint}
            keys="wide"
            words={words}
            className="ns-results"
            style={{ position: "fixed", ...place }}
          />,
          document.body,
        )}
    </TopBarSearchField>
  )
}
