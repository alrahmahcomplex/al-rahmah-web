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
// they went, so a page they reach counts as opened directly. Where the browser has the Navigation API, a tab with no
// page of this site before the current one never counts.

const KEY = "kit:page-trail"

/**
 * The tab's note. `from` is the page this one was reached from: a path; ""
 * for a full load from this site when the tab has no note of the page before
 * (storage blocked, or the note names this page); null when the page was
 * opened directly.
 */
export type PageNote = { path: string; from: string | null }

export type PageNoteInputs = {
  /** The note this document kept for its last page; null on the first page after a load. */
  before: PageNote | null
  /** The note sessionStorage held when the document loaded. */
  stored: PageNote | null
  /** Whether this document was loaded by the browser's reload. */
  reloaded: boolean
  /** The page the browser's back or forward button went to, if that was the last move. */
  popped: string | null
  /** document.referrer, and this site's origin. */
  referrer: string
  origin: string
  historyLength: number
}

/** The note for `path`, from what the tab knows (pure, for the tests). */
export function noteFor(path: string, { before, stored, reloaded, popped, referrer, origin, historyLength }: PageNoteInputs): PageNote {
  if (before) {
    if (before.path === path) return before
    return { path, from: popped === path ? null : before.path }
  }
  // A reload keeps the note the page had.
  if (reloaded && stored && stored.path === path) return stored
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
      const { path, from } = value as Record<string, unknown>
      if (typeof path === "string" && (typeof from === "string" || from === null)) return { path, from }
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
    reloaded: !kept && wasReloaded(),
    popped,
    referrer: document.referrer,
    origin: window.location.origin,
    historyLength: window.history.length,
  })
}

function wasReloaded() {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
  return entry?.type === "reload"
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

const noSubscribe = () => () => {}

/**
 * Whether the page on screen was reached from a page of the app in this tab,
 * so `router.back()` returns there. False while the page is drawn on the
 * server. `within` counts only pages under that path, such as "/staff", so a
 * staff page reached from the public site counts as opened directly.
 */
export function useCameFromApp({ within }: { within?: string } = {}): boolean {
  const pathname = usePathname()
  return useSyncExternalStore(
    noSubscribe,
    () => mayGoBack() && cameFromNote(noteNow(pathname), within),
    () => false,
  )
}

/**
 * How many steps back the page before this one is (pure, for the tests).
 * `pageParams` are the query keys that are this page's own steps, such as a
 * record's `tab`: Back passes the entries that differ from this one only in
 * them, and lands on the nearest entry before them. Any other difference,
 * such as the agents' `/students?year=`, is another page. `urls` are the
 * tab's entries of this site, `index` the current one's. 1 when the entry
 * just before is another page, or an entry can't be read.
 */
export function stepsBack(urls: readonly string[], index: number, pageParams: readonly string[] = []): number {
  if (pageParams.length === 0) return 1
  const pageOf = (url: string) => {
    try {
      const parsed = new URL(url)
      for (const key of pageParams) parsed.searchParams.delete(key)
      parsed.searchParams.sort()
      return `${parsed.pathname}?${parsed.searchParams}`
    } catch {
      return null
    }
  }
  const here = pageOf(urls[index] ?? "")
  if (here === null) return 1
  for (let i = index - 1; i >= 0; i--) {
    const page = pageOf(urls[i])
    if (page === null) return 1
    if (page !== here) return index - i
  }
  return 1
}

type NavigationEntries = { currentEntry?: { index: number } | null; entries?: () => { url: string | null }[] }

/** Steps back to the page before, past this page's own steps, where the browser lists the tab's entries. */
function stepsBackNow(pageParams: readonly string[]) {
  const navigation = (window as Window & { navigation?: NavigationEntries }).navigation
  const current = navigation?.currentEntry
  if (!current || typeof navigation?.entries !== "function") return 1
  return stepsBack(
    navigation.entries().map((entry) => entry.url ?? ""),
    current.index,
    pageParams,
  )
}

/** The query key of a page's tabs (the kit's Tabs): Back passes them by default. */
const PAGE_TABS = ["tab"] as const

/**
 * The one way back of the app's Back parts (`BackButton`, `GoBackOrHome`, the
 * agents' top bar): whether the page before this one in the tab is the app's
 * (`useCameFromApp`), and the step back to it. The step passes the page's own
 * entries (`pageParams`) where the browser lists them (the Navigation API);
 * elsewhere it is the browser's one step back.
 * `pageParams` is `["tab"]` unless a page names its own: `?tab=` is always a
 * page's tabs in the app (the kit's Tabs). `[]` makes it one step.
 * `cameFromApp` overrides the answer, for the design site's examples.
 */
export function useGoBack({
  within,
  cameFromApp,
  pageParams = PAGE_TABS,
}: { within?: string; cameFromApp?: boolean; pageParams?: readonly string[] } = {}): { cameFromApp: boolean; goBack: () => void } {
  const router = useRouter()
  const cameIn = useCameFromApp({ within })
  return {
    cameFromApp: cameFromApp ?? cameIn,
    goBack: () => {
      const steps = stepsBackNow(pageParams)
      if (steps > 1) window.history.go(-steps)
      else router.back()
    },
  }
}
