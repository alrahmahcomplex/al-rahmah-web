"use client"

import { Dialog } from "@base-ui/react/dialog"
import { usePathname } from "next/navigation"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"

import { RoundButton } from "../button"
import "../rise.css"
import { ScrollBar } from "../scroll-bar"
import { Toaster } from "../toast"
import { useInBrowser } from "../use-in-browser"
import { SIDEBAR_RAIL_COOKIE, SIDEBAR_WIDTH_COOKIE, clearedSidebarCookie, sidebarCookie } from "./cookies"
import { rememberScroll, savedScroll } from "./scroll-memory"
import "./shell.css"
import { SidebarBoundary, SidebarContent } from "./sidebar"
import {
  FIRST_WIDTH,
  KEY_STEP,
  OPEN_MIN,
  SIDEBAR_BASE,
  clampWidth,
  sidebarLimits,
  titleSize,
  type SidebarLimits,
} from "./sidebar-width"
import type { ShellItem, ShellSections } from "./types"

const PHONE = "(max-width: 860px)"
// A row's side padding, the gap after its icon and the icon (new-shell.css).
const ROW_PADDING = 12
const ROW_GAP = 12
const ICON = 16
// Before the fonts are measured: where the title starts and its width at 14px.
const TITLE_LEFT = 50
const TITLE_WIDTH_GUESS = 132

let canvas: CanvasRenderingContext2D | null = null

type Parts = {
  root: HTMLDivElement
  aside: HTMLElement
  name: HTMLDivElement
  stage: HTMLDivElement
  scroll: HTMLDivElement
  page: HTMLElement
}

/** Measures the open sidebar's limits and the brand title, or null when the sidebar is not on screen (a phone). */
function measure(parts: Parts): { limits: SidebarLimits; titleLeft: number; titleWidth: number } | null {
  const { root, aside, name, stage, scroll, page } = parts
  if (!aside.getClientRects().length) return null
  canvas ??= document.createElement("canvas").getContext("2d")
  let longest = 0
  aside.querySelectorAll<HTMLElement>(".ns-link").forEach((link) => {
    const label = link.querySelector<HTMLElement>("[data-label]")?.dataset.label ?? ""
    const style = getComputedStyle(link)
    if (!canvas) return
    canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    longest = Math.max(longest, canvas.measureText(label).width)
  })
  const title = name.querySelector("b")
  const titleFont = title ? parseFloat(getComputedStyle(title).fontSize) : 0
  const titleWidth = titleFont ? (name.getBoundingClientRect().width * 14) / titleFont : TITLE_WIDTH_GUESS
  const limits = sidebarLimits({
    rowPadding: ROW_PADDING,
    rowGap: ROW_GAP,
    iconSize: ICON,
    longestLabel: longest,
    framePadding: parseFloat(getComputedStyle(root).paddingLeft) || 16,
    titleLeft: name.offsetLeft || TITLE_LEFT,
    titleWidth,
    pagePadding: parseFloat(getComputedStyle(scroll).paddingLeft) || 0,
    pageMax: parseFloat(getComputedStyle(page).maxWidth) || Number.MAX_SAFE_INTEGER,
    stageAtBase: stage.clientWidth + (aside.getBoundingClientRect().width - SIDEBAR_BASE),
    openMin: OPEN_MIN,
  })
  return { limits, titleLeft: name.offsetLeft || TITLE_LEFT, titleWidth }
}

export type ShellProps = {
  items: ShellItem[]
  /** The sidebar's groups, in order; a group with nothing in it is left out. */
  groups: readonly string[]
  /** The href of the sidebar row marked current, or none. */
  current: string | undefined
  /** The sidebar folded to its icons when the document loads, from the rail cookie. */
  folded: boolean
  /** The sidebar's open width when the document loads, from its cookie; null for the narrowest. */
  sidebarWidth: number | null
  /** Subtitle under "Al-Rahmah Complex" in the sidebar ("Admissions Portal" for staff). */
  brandSubtitle: string
  /** Accessible name of the sidebar navigation landmark ("Staff" for staff). */
  navLabel: string
  /** Custom top-bar controls after the toggle, with no Menu or drawer (the agents app). */
  topBar?: ReactNode
  /** What the top bar holds after the toggle; the phone's Menu and drawer stay (staff: search, bell and person). */
  topBarEnd?: ReactNode
  /** Which site the shell frames, as a data attribute on it. */
  site?: "staff" | "agents" | "design"
  /** Document language attribute for the shell container (used by bilingual agents pages). */
  lang?: string
  /** A page's sections, listed under its row in the sidebar (the design site). */
  sections?: ShellSections
  children: ReactNode
}

/**
 * Every site's frame (DESIGN.md, The staff shell): the sidebar, the top bar
 * in the white frame, and the rounded stage holding the page. From 861px the
 * sidebar folds to its icons and can be dragged wider; up to 860px it is a
 * drawer opened from the Menu button. Staff, the agents app and the design
 * site each pass their own rows and top bar.
 */
export function Shell({
  items,
  groups,
  current,
  folded: foldedAtLoad,
  sidebarWidth: widthAtLoad,
  brandSubtitle,
  navLabel,
  topBar,
  topBarEnd,
  site = "staff",
  lang,
  sections,
  children,
}: ShellProps) {
  const pathname = usePathname()

  // The layout keeps the shell mounted across staff pages, so the sidebar
  // preferences live here, and so does whether the person has moved from
  // the page the document loaded on.
  const [folded, setFolded] = useState(foldedAtLoad)
  const [chosen, setChosen] = useState(widthAtLoad)
  const [firstPath] = useState(pathname)
  const [navigated, setNavigated] = useState(false)
  if (!navigated && pathname !== firstPath) setNavigated(true)

  const [drawer, setDrawer] = useState(false)
  // `chosen` is the open width the person set (null keeps the narrowest,
  // which is measured); `width` is what is drawn, within the limits.
  const [width, setWidth] = useState(chosen ?? FIRST_WIDTH)
  const [title, setTitle] = useState(() => titleSize(chosen ?? FIRST_WIDTH, TITLE_LEFT, TITLE_WIDTH_GUESS))
  const [limits, setLimits] = useState<SidebarLimits | null>(null)
  const [resizing, setResizing] = useState(false)
  // False while the server's HTML is shown, true once the shell has hydrated.
  const live = useInBrowser()

  const rootRef = useRef<HTMLDivElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const nameRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  const measured = useRef<ReturnType<typeof measure>>(null)

  const parts = (): Parts | null => {
    const [root, aside, name, stage, scroll, page] = [rootRef.current, asideRef.current, nameRef.current, stageRef.current, scrollRef.current, pageRef.current]
    return root && aside && name && stage && scroll && page ? { root, aside, name, stage, scroll, page } : null
  }

  /** Sets the open width within the measured limits; `remember` writes the cookie. */
  const apply = useCallback((next: number | null, remember?: "keep" | "clear") => {
    const found = measured.current
    if (!found) return
    const value = clampWidth(next ?? found.limits.min, found.limits)
    setWidth(value)
    setTitle(titleSize(value, found.titleLeft, found.titleWidth))
    if (remember === "keep") {
      setChosen(value)
      document.cookie = sidebarCookie(SIDEBAR_WIDTH_COOKIE, String(value))
    } else if (remember === "clear") {
      setChosen(null)
      document.cookie = clearedSidebarCookie(SIDEBAR_WIDTH_COOKIE)
    }
  }, [])

  // The limits depend on the labels (the current one is wider), the fonts and
  // the window, so they are measured again whenever one of those changes.
  const chosenRef = useRef(chosen)
  useEffect(() => {
    chosenRef.current = chosen
  }, [chosen])
  useLayoutEffect(() => {
    const remeasure = () => {
      const found = parts() && measure(parts()!)
      if (!found) return
      measured.current = found
      setLimits(found.limits)
      apply(chosenRef.current)
    }
    remeasure()
    window.addEventListener("resize", remeasure)
    let live = true
    document.fonts?.ready.then(() => live && remeasure())
    return () => {
      live = false
      window.removeEventListener("resize", remeasure)
    }
  }, [pathname, folded, apply])

  // The drawer belongs to phones: widening the window past 860px closes it.
  useEffect(() => {
    const query = matchMedia(PHONE)
    const close = () => {
      if (!query.matches) setDrawer(false)
    }
    query.addEventListener("change", close)
    return () => query.removeEventListener("change", close)
  }, [])

  // Each history entry keeps its own scroll position: a new page starts at
  // the top, Back returns to where it was. After a navigation the stage takes
  // focus, so the keyboard scrolls the new page; not on the page the document
  // loaded on. Runs in the layout phase, before any scroll event of the new
  // page can be saved under its entry.
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    const saved = savedScroll()
    // On the page the document loaded on there is nothing to put back: leave
    // any scroll the person made before the page came alive.
    if (saved === undefined && !navigated) return
    const target = saved ?? 0
    let frame = 0
    let tries = 0
    const place = () => {
      scroll.scrollTop = target
      if (scroll.scrollTop < target - 1 && tries++ < 60) frame = requestAnimationFrame(place)
    }
    place()
    if (navigated) scroll.focus({ preventScroll: true })
    return () => cancelAnimationFrame(frame)
  }, [pathname, navigated])
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    let frame = 0
    const save = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          rememberScroll(scroll.scrollTop)
        })
    }
    scroll.addEventListener("scroll", save, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      scroll.removeEventListener("scroll", save)
    }
  }, [])

  function toggle() {
    const next = !folded
    setFolded(next)
    document.cookie = sidebarCookie(SIDEBAR_RAIL_COOKIE, next ? "1" : "0")
  }

  function startResize(event: PointerEvent<HTMLDivElement>) {
    const handle = event.currentTarget
    const aside = asideRef.current
    if (!aside || event.button !== 0) return
    const start = event.clientX
    const from = aside.getBoundingClientRect().width
    let last = from
    handle.setPointerCapture(event.pointerId)
    setResizing(true)
    event.preventDefault()
    const move = (e: globalThis.PointerEvent) => {
      last = from + e.clientX - start
      apply(last)
    }
    const up = () => {
      setResizing(false)
      apply(last, "keep")
      handle.removeEventListener("pointermove", move)
      handle.removeEventListener("pointerup", up)
      handle.removeEventListener("pointercancel", up)
    }
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", up)
    handle.addEventListener("pointercancel", up)
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!limits) return
    const to = { ArrowLeft: width - KEY_STEP, ArrowRight: width + KEY_STEP, Home: limits.min, End: limits.max }[event.key]
    if (to === undefined) return
    event.preventDefault()
    if (event.key === "Home") apply(null, "clear")
    else apply(to, "keep")
  }

  const style = { "--ns-open": `${width}px`, "--ns-title": `${title.toFixed(2)}px` } as CSSProperties

  return (
    <>
      <div
        ref={rootRef}
        lang={lang}
        data-shell="new"
        data-staff-shell={site === "staff" ? "" : undefined}
        data-agents-shell={site === "agents" ? "" : undefined}
        data-design-shell={site === "design" ? "" : undefined}
        data-folded={folded ? "" : undefined}
        data-resizing={resizing ? "" : undefined}
        data-live={live ? "" : undefined}
        className="ns"
        style={style}
      >
        <aside ref={asideRef} id="staff-sidebar" aria-label="Sidebar" className="ns-sb">
          <div className="ns-sb-in">
            <SidebarBoundary items={items}>
              <SidebarContent
                items={items}
                current={current}
                folded={folded}
                nameRef={nameRef}
                brandSubtitle={brandSubtitle}
                navLabel={navLabel}
                groups={groups}
                sections={sections}
              />
            </SidebarBoundary>
          </div>
          {!folded && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the sidebar. Arrow keys move it, double-click resets it."
              aria-controls="staff-sidebar"
              aria-valuenow={width}
              aria-valuemin={limits?.min}
              aria-valuemax={limits?.max}
              aria-valuetext={`${width} pixels wide`}
              tabIndex={0}
              className="ns-rz"
              data-drag={resizing ? "" : undefined}
              onPointerDown={startResize}
              onDoubleClick={() => apply(null, "clear")}
              onKeyDown={resizeByKey}
            />
          )}
        </aside>

        <div className="ns-main">
          <header className="ns-tb">
            {topBar ? (
              <>
                <RoundButton
                  icon="panel"
                  label="Fold or open the sidebar"
                  size={40}
                  quiet
                  className="ns-tog"
                  aria-pressed={!folded}
                  aria-controls="staff-sidebar"
                  onClick={toggle}
                />
                {topBar}
              </>
            ) : (
              <>
                <Dialog.Root open={drawer} onOpenChange={(next) => setDrawer(next)}>
                  <Dialog.Trigger render={<RoundButton icon="menu" label="Open the menu" size={40} className="ns-menu" />} />
                  <Dialog.Portal>
                    <Dialog.Backdrop className="ns-drawer-back" />
                    <Dialog.Popup aria-label="Menu" data-shell="new" className="ns-drawer">
                      <SidebarBoundary items={items} onChoose={() => setDrawer(false)}>
                        <SidebarContent
                          items={items}
                          current={current}
                          onChoose={() => setDrawer(false)}
                          brandSubtitle={brandSubtitle}
                          navLabel={navLabel}
                          groups={groups}
                          sections={sections}
                          sectionsId="ns-sections-drawer"
                        />
                      </SidebarBoundary>
                    </Dialog.Popup>
                  </Dialog.Portal>
                </Dialog.Root>
                <RoundButton
                  icon="panel"
                  label="Fold or open the sidebar"
                  size={40}
                  quiet
                  className="ns-tog"
                  aria-pressed={!folded}
                  aria-controls="staff-sidebar"
                  onClick={toggle}
                />
                {topBarEnd}
              </>
            )}
          </header>

          <div ref={stageRef} className="ns-stage">
            {/* data-stage-scroll and --kit-stage-pt: the guided form scrolls this area and pins its progress bar to its top (#321). */}
            <div ref={scrollRef} className="ns-scroll" data-stage-scroll="" tabIndex={-1}>
              <main ref={pageRef} className="ns-page" data-rise="page">
                {children}
              </main>
            </div>
          </div>
          {/* The stage's scrollbar, in the white gutter right of the stage. */}
          <ScrollBar target={scrollRef} className="ns-vbar" />
        </div>
      </div>
      {/* Outside the grid: the toaster renders a section of its own. */}
      <Toaster within={stageRef} />
    </>
  )
}
