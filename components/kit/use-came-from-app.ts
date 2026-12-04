"use client"

import { usePathname, useRouter } from "next/navigation"
import { useEffect, useSyncExternalStore } from "react"

// Whether the page on screen was reached from another page of the app in
// this tab, so "Go back" can return there (#509, prototype v65). Opened
// directly (typed, pasted, a bookmark, a link from WhatsApp or another site,
// an old link opened in a new tab), it was not, and the way out is Home.
//
// Inside the app Next.js changes pages without reloading, so the browser's
// referrer stays that of the first page. `PageTrail`, in the root layout,
// keeps a note for the tab instead: the page on screen and the page it was
// reached from. The note lives in sessionStorage, so a reload keeps it. A
// full page load counts only when its referrer is this site and the tab has
// a page before it (`history.length > 1`). The referrer names only the site
// (Referrer-Policy: strict-origin), never the page, so the page before is the
// one the tab's note last named. On Previews and locally the public site and
// the staff portal share a host, so that page decides which of them the tab
// came from. The browser's back and forward buttons can't tell which way
// they went, so the note marks a page they reach (`back`) and names no page
// before it. Where the browser has the Navigation API, the tab's own entries
// then name it (`useCameFromApp`), so Back never bounces between two pages.
// A page opened directly still counts as opened directly, whatever the tab
// held before it (#509).

const KEY = "kit:page-trail"

/**
 * The tab's note. `from` is the page this one was reached from: a path; ""
 * for a full load from this site when the tab has no note of the page before
 * (storage blocked, or the note names this page); null when the page was
 * opened directly.
 */
export type PageNote = {
  path: string
  from: string | null
  /** Reached by the browser's back or forward button: the tab's entries name the page before it. */
  back?: true
}

export type PageNoteInputs = {
  /** The note this document kept for its last page; null on the first page after a load. */
  before: PageNote | null
  /** The note sessionStorage held when the document loaded. */
  stored: PageNote | null
  /** Whether this document was loaded by the browser's reload. */
  reloaded: boolean
  /** The page the browser's back or forward button went to, if that was the last move. */
  popped: string | null
  /** Whether this document was loaded by the browser's back or forward button. */
  traversed?: boolean
  /** document.referrer, and this site's origin. */
  referrer: string
  origin: string
  historyLength: number
}

/** The note for `path`, from what the tab knows (pure, for the tests). */
export function noteFor(path: string, { before, stored, reloaded, popped, traversed, referrer, origin, historyLength }: PageNoteInputs): PageNote {
  if (before) {
    if (before.path === path) return before
    return popped === path ? { path, from: null, back: true } : { path, from: before.path }
  }
  // A reload keeps the note the page had.
  if (reloaded && stored && stored.path === path) return stored
  if (traversed) return { path, from: null, back: true }
  if (!sameOrigin(referrer, origin) || historyLength <= 1) return { path, from: null }
  // A full load from this site: the page before is the last one the tab noted.
  return { path, from: stored && stored.path !== path ? stored.path : "" }
}

/**
 * Whether a note says the page came from the app; `within` asks for a page
 * under that path, such as "/staff". An unknown page ("") counts only without
 * `within`: it may be any page of this host.
 */
export function cameFromNote(note: PageNote, within?: string): boolean {
  if (note.from === null || (within && note.from === "")) return false
  if (!within) return true
  return note.from === within || note.from.startsWith(`${within}/`)
}

function sameOrigin(referrer: string, origin: string) {
  if (!referrer) return false
  try {
    return new URL(referrer).origin === origin
  } catch {
    return false
  }
}

let kept: PageNote | null = null
let popped: string | null = null

function readStored(): PageNote | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "null")
    if (value && typeof value === "object" && "path" in value && "from" in value) {
      const { path, from, back } = value as Record<string, unknown>
      if (typeof path === "string" && (typeof from === "string" || from === null)) return back === true ? { path, from, back } : { path, from }
    }
  } catch {
    // No storage (a private window, blocked site data): the page counts as opened directly.
  }
  return null
}

function noteNow(path: string): PageNote {
  return noteFor(path, {
    before: kept,
    stored: kept ? null : readStored(),
    reloaded: !kept && loadedBy() === "reload",
    traversed: !kept && loadedBy() === "back_forward",
    popped,
    referrer: document.referrer,
    origin: window.location.origin,
    historyLength: window.history.length,
  })
}

function loadedBy() {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
  return entry?.type
}

/** False when the browser knows there is no page of this site before this one in the tab. */
function mayGoBack() {
  const navigation = (window as Window & { navigation?: { canGoBack?: boolean } }).navigation
  return navigation?.canGoBack !== false
}

/** Writes the tab's note on every page change. Rendered once, in the root layout. */
export function PageTrail() {
  const pathname = usePathname()
  useEffect(() => {
    const onPop = () => {
      popped = window.location.pathname
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])
  useEffect(() => {
    kept = noteNow(pathname)
    popped = null
    try {
      sessionStorage.setItem(KEY, JSON.stringify(kept))
    } catch {
      // The note stays in memory for this document.
    }
  }, [pathname])
  return null
}

/** The query key of a page's tabs (the kit's Tabs): Back passes them by default. */
const PAGE_TABS = ["tab"] as const

/**
 * The page before this one in the tab's entries (pure, for the tests): the
 * nearest earlier entry that is another page, and how many steps back it is.
 * `pageParams` are the query keys that are this page's own steps, such as a
 * record's `tab`: entries that differ from this one only in them are the same
 * page, and Back passes them. Any other difference, such as the agents'
 * `/students?year=`, is another page. With no `pageParams` it is the entry
 * just before. `urls` are the tab's entries of this site (the Navigation
 * API's `entries()`), `index` the current one's. "none" when no earlier entry
 * is another page; "unknown" when an entry can't be read.
 */
export function pageBefore(urls: readonly string[], index: number, pageParams: readonly string[] = []): { steps: number; path: string } | "none" | "unknown" {
  const read = (url: string | undefined) => {
    try {
      const parsed = new URL(url ?? "")
      for (const key of pageParams) parsed.searchParams.delete(key)
      parsed.searchParams.sort()
      return { path: parsed.pathname, page: `${parsed.pathname}?${parsed.searchParams}` }
    } catch {
      return null
    }
  }
  const here = read(urls[index])
  if (here === null) return "unknown"
  for (let i = index - 1; i >= 0; i--) {
    const entry = read(urls[i])
    if (entry === null) return "unknown"
    if (pageParams.length === 0 || entry.page !== here.page) return { steps: index - i, path: entry.path }
  }
  return "none"
}

type Navigation = {
  canGoBack?: boolean
  currentEntry?: { index: number } | null
  entries?: () => { url: string | null; sameDocument?: boolean }[]
  addEventListener?: (type: "currententrychange", listener: () => void) => void
  removeEventListener?: (type: "currententrychange", listener: () => void) => void
}

function navigationNow(): Navigation | undefined {
  return (window as Window & { navigation?: Navigation }).navigation
}

/** The page before this one, from the tab's entries where the browser lists them (the Navigation API). */
function pageBeforeNow(pageParams: readonly string[]): { steps: number; path: string; sameDocument: boolean } | "none" | "unknown" {
  const navigation = navigationNow()
  const current = navigation?.currentEntry
  if (!current || typeof navigation?.entries !== "function") return "unknown"
  const entries = navigation.entries()
  const before = pageBefore(
    entries.map((entry) => entry.url ?? ""),
    current.index,
    pageParams,
  )
  if (typeof before !== "object") return before
  // Whether the page before is in this same document: a step the app made, not a new address opened in the tab.
  return { ...before, sameDocument: entries[current.index - before.steps]?.sameDocument === true }
}

function subscribeEntries(onChange: () => void) {
  const navigation = navigationNow()
  navigation?.addEventListener?.("currententrychange", onChange)
  return () => navigation?.removeEventListener?.("currententrychange", onChange)
}

/**
 * Whether the page before this one in the tab is a page of the app, so Back
 * returns there. False while the page is drawn on the server. `within` counts
 * only pages under that path, such as "/staff", so a staff page reached from
 * the public site counts as opened directly. `pageParams` are the query keys
 * of this page's own steps, `["tab"]` by default (see `pageBefore`).
 *
 * The tab's note answers. A page reached by the browser's back or forward
 * button has no page before it in the note; where the browser lists the tab's
 * entries (the Navigation API), they name it, so Back still returns there.
 * Where they are listed, they must agree with the note for any page, and
 * they add a step the note can't see: the same page with another query, such
 * as a list's year.
 * A page opened directly (typed, pasted, a bookmark) never counts (#509).
 */
export function useCameFromApp({ within, pageParams = PAGE_TABS }: { within?: string; pageParams?: readonly string[] } = {}): boolean {
  const pathname = usePathname()
  return useSyncExternalStore(
    subscribeEntries,
    () => {
      if (!mayGoBack()) return false
      const note = noteNow(pathname)
      const before = pageBeforeNow(pageParams)
      const listed = typeof before === "object" && cameFromNote({ path: pathname, from: before.path }, within)
      // The note follows paths only. A step that changed only the query, such
      // as a list's year, is one the browser lists on this same path, in this
      // same document; an address pasted into the tab loads a new one.
      if (!note.back && !cameFromNote(note, within)) return listed && typeof before === "object" && before.path === pathname && before.sameDocument
      // Where the browser lists the tab's entries, the page before must be
      // there too: a page replaced in place (a sent request) leaves none.
      if (before === "unknown") return !note.back
      return listed
    },
    () => false,
  )
}

/**
 * The one way back of the app's Back parts (`BackButton`, `GoBackOrHome`, the
 * agents' top bar): whether the page before this one in the tab is the app's
 * (`useCameFromApp`), and the step back to it, past the page's own entries
 * (`pageParams`, `["tab"]` by default; `[]` makes it one step) where the
 * browser lists them. Elsewhere it is the browser's one step back.
 * `cameFromApp` overrides the answer, for the design site's examples.
 */
export function useGoBack({
  within,
  cameFromApp,
  pageParams = PAGE_TABS,
}: { within?: string; cameFromApp?: boolean; pageParams?: readonly string[] } = {}): { cameFromApp: boolean; goBack: () => void } {
  const router = useRouter()
  const cameIn = useCameFromApp({ within, pageParams })
  return {
    cameFromApp: cameFromApp ?? cameIn,
    goBack: () => {
      const before = pageBeforeNow(pageParams)
      if (typeof before === "object" && before.steps > 1) window.history.go(-before.steps)
      else router.back()
    },
  }
}
