"use client"

import { usePathname, useRouter } from "next/navigation"
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react"
import { createPortal } from "react-dom"

import { Icon } from "@/components/icons"
import { Highlight, KeyHint, SearchResults, StatusChip, Tag, type SearchResultGroup, type SearchResultRow } from "@/components/kit"

import { currentNavHref } from "../navigation"
import type { ShellItem } from "../shell-types"
import { searchStaffAppAction } from "./search-actions"
import { orderGroups, pageGroup, type Marked, type SearchViewGroup, type SearchViewRow } from "./search-view"

// The top bar search (prototype KiK2z8WYtqW3ujuhKijF5u v5). Clicking the box
// opens nothing; the first letter typed opens the results, grouped by page,
// the page you are on first, 3 a group with "Show N more". The search runs
// on the server after a short pause. Arrows move, Enter opens (the first row
// if nothing was moved to), Esc clears and then leaves the box. Shift+S
// comes to the box from anywhere you are not typing. Leaving the box keeps
// the words and closes the results; coming back opens them again. Another
// page, or a reload, empties it.

const PAUSE_MS = 200
const SHOWN = 3
const PHONE = "(max-width: 860px)"
// The widest the results open, and how far they keep from the window's edge.
const PANEL_WIDTH = 560
const EDGE = 16

const KEYS = [{ label: "Shift", icon: "shift" as const }, { label: "S" }]

// Where Shift+S types a capital S instead of coming to the search.
const NOT_TYPING = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"])
function isTypingIn(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLElement && element.isContentEditable) return true
  const tag = element.tagName
  if (tag === "TEXTAREA" || tag === "SELECT") return true
  return tag === "INPUT" && !NOT_TYPING.has((element as HTMLInputElement).type)
}

/** Whether a key press is the search's shortcut: Shift+S with no Ctrl, Meta or Alt, while not typing in a box. */
export function isSearchShortcut(event: Pick<globalThis.KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">, focused: Element | null): boolean {
  return event.key === "S" && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingIn(focused)
}

type Found = { query: string; groups: SearchViewGroup[] } | { query: string; failed: true }

// One stop of the arrows: a row or an "Open in …" (both open a page), or a "Show N more".
type Item = { id: string; kind: "go"; href: string } | { id: string; kind: "more"; area: string }

function MarkedText({ value }: { value: Marked }) {
  return <Highlight text={value.text} marks={value.marks} />
}

function Caption({ parts }: { parts: Marked[] }) {
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && " · "}
          <MarkedText value={part} />
        </span>
      ))}
    </>
  )
}

export function TopBarSearch({ pages }: { pages: readonly ShellItem[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const [value, setValue] = useState("")
  const [focused, setFocused] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const [active, setActive] = useState(0)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [place, setPlace] = useState<CSSProperties | null>(null)
  const latest = useRef(0)

  // Another page empties the box.
  const [pathFor, setPathFor] = useState(pathname)
  if (pathFor !== pathname) {
    setPathFor(pathname)
    setValue("")
    setFound(null)
    setExpanded(new Set())
    setActive(0)
  }

  const typed = value.trim()

  // The search, a short pause after the last letter. An answer to an older
  // query is dropped.
  useEffect(() => {
    const ask = ++latest.current
    if (typed === "") return
    const timer = setTimeout(async () => {
      let next: Found
      try {
        const answer = await searchStaffAppAction(typed)
        next = answer.ok ? { query: typed, groups: answer.groups } : { query: typed, failed: true }
      } catch {
        next = { query: typed, failed: true }
      }
      if (ask === latest.current) setFound(next)
    }, PAUSE_MS)
    return () => clearTimeout(timer)
  }, [typed])

  // Shift+S, wherever the person is not typing.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || !isSearchShortcut(event, document.activeElement)) return
      event.preventDefault()
      inputRef.current?.focus()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const open = focused && typed !== ""
  const current = currentNavHref(pathname, pages.map((page) => page.href))
  const pagesGroup = pageGroup(typed, pages)
  // Only the answer to the words in the box is shown or chosen: while the
  // next one is on its way the results wait, so Enter can't open a row of
  // the words before.
  const answered = found !== null && found.query === typed
  const served = answered && "groups" in found ? found.groups : null
  const groups = served ? orderGroups(pagesGroup ? [...served, pagesGroup] : served, current) : []
  const state: "results" | "waiting" | "empty" | "failed" = !answered ? "waiting" : groups.length > 0 ? "results" : "failed" in found ? "failed" : "empty"

  const rowId = (row: SearchViewRow) => `${listId}-${row.key}`
  const moreId = (area: string) => `${listId}-more-${area}`
  const openId = (area: string) => `${listId}-open-${area}`
  const visible = groups.map((group) => ({ group, rows: expanded.has(group.area) ? group.rows : group.rows.slice(0, SHOWN) }))
  // What the arrows move through: each group's rows, then its "Show N more",
  // then its "Open in …". Nothing moved to yet means the first row.
  const items: Item[] = visible.flatMap(({ group, rows }) => [
    ...rows.map((row): Item => ({ id: rowId(row), kind: "go", href: row.href })),
    ...(!expanded.has(group.area) && group.rows.length > SHOWN ? [{ id: moreId(group.area), kind: "more" as const, area: group.area }] : []),
    ...(group.openIn ? [{ id: openId(group.area), kind: "go" as const, href: group.openIn.href }] : []),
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

  // The active row stays in view as the arrows move.
  const activeId = at >= 0 ? items[at].id : null
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" })
  }, [activeId])

  function clear() {
    latest.current++
    setValue("")
    setFound(null)
    setExpanded(new Set())
    setActive(0)
  }

  function go(href: string) {
    clear()
    inputRef.current?.blur()
    router.push(href)
  }

  function expand(area: string) {
    setExpanded((now) => new Set(now).add(area))
  }

  // A row or an "Open in …" opens its page; "Show N more" opens the group, and
  // the arrows stay where it was, on the first row it showed.
  function choose(item: Item) {
    if (item.kind === "go") go(item.href)
    else expand(item.area)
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
    key: group.area,
    title: group.title,
    count: group.count,
    openIn: group.openIn && {
      id: openId(group.area),
      label: group.openIn.label,
      href: group.openIn.href,
      onFollow: () => {
        clear()
        inputRef.current?.blur()
      },
    },
    rows: rows.map(
      (row): SearchResultRow => ({
        id: rowId(row),
        icon: row.icon,
        title: <MarkedText value={row.title} />,
        caption: <Caption parts={row.caption} />,
        trailing:
          row.tags.length > 0 ? (
            <>
              {row.tags.map((tag) => (tag.status ? <StatusChip key={tag.label} status={tag.status} /> : <Tag key={tag.label} tone={tag.tone ?? "line"}>{tag.label}</Tag>))}
            </>
          ) : undefined,
      }),
    ),
    more: expanded.has(group.area) ? 0 : group.rows.length - SHOWN,
    moreId: moreId(group.area),
    onMore: () => expand(group.area),
  }))
  const byId = new Map(items.map((item) => [item.id, item]))

  return (
    <div ref={boxRef} role="search" aria-label="Staff app" className="ns-search">
      <Icon name="search" size={17} className="ns-search-ic" />
      <input
        ref={inputRef}
        type="search"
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
        aria-label="Search the staff app"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && activeId ? activeId : undefined}
        aria-keyshortcuts="Shift+S"
        placeholder="Search a student, an agent code, or something else"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        data-size="search"
        data-align="start"
        className="kit-field"
      />
      {!focused && value === "" && <KeyHint keys={KEYS} className="ns-search-keys" />}
      {value !== "" && (
        <button
          type="button"
          className="kit-search-x ns-search-x"
          aria-label="Clear the search"
          data-icon-host=""
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            clear()
            inputRef.current?.focus()
          }}
        >
          <Icon name="x" size={16} />
        </button>
      )}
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
            emptyTitle={state === "failed" ? "The search could not be run." : `Nothing matches “${typed}”.`}
            emptyHint={state === "failed" ? "Try again in a moment." : "Check the spelling, or try part of a name or a code."}
            keys="wide"
            className="ns-results"
            style={{ position: "fixed", ...place }}
          />,
          document.body,
        )}
    </div>
  )
}
