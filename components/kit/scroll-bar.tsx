"use client"

import { useEffect, useRef, type RefObject } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * The app's scrollbar (DESIGN.md, The staff shell, Outside scrollbar): a
 * thin, light, round bar with no arrows, drawn outside what it scrolls,
 * whose own bar is hidden. The stage's sits in the white gutter right of the
 * stage; a filling card's sits just outside the card's right edge. It shows
 * only while there is more to scroll, follows the scroll once per frame, and
 * takes presses and drags. Not on a touch screen, where the finger scrolls.
 *
 * Place it beside the scrolling element, inside a positioned parent; the
 * `className` sets where it sits. `axis="x"` turns it sideways, under what
 * it scrolls (the standard table's bar under the card's bottom edge).
 */
export function ScrollBar({ target, axis = "y", className }: { target: RefObject<HTMLElement | null>; axis?: "x" | "y"; className?: string }) {
  const barRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const scroll = target.current
    const bar = barRef.current
    const thumb = thumbRef.current
    if (!scroll || !bar || !thumb) return
    if (typeof matchMedia !== "function" || typeof ResizeObserver !== "function" || matchMedia("(pointer: coarse)").matches) return

    const across = axis === "x"
    // Along the bar: its length, the content's, what shows of it and how far it has scrolled.
    const length = () => (across ? bar.clientWidth : bar.clientHeight)
    const full = () => (across ? scroll.scrollWidth : scroll.scrollHeight)
    const view = () => (across ? scroll.clientWidth : scroll.clientHeight)
    const at = () => (across ? scroll.scrollLeft : scroll.scrollTop)
    const go = (to: number) => {
      if (across) scroll.scrollLeft = to
      else scroll.scrollTop = to
    }
    const pointer = (event: PointerEvent) => (across ? event.clientX : event.clientY)
    const thumbLength = () => (across ? thumb.offsetWidth : thumb.offsetHeight)

    let frame = 0
    const sync = () => {
      frame = 0
      const size = length()
      const range = full() - view()
      if (range < 2 || size < 40) {
        bar.removeAttribute("data-on")
        return
      }
      bar.setAttribute("data-on", "")
      const thumbSize = Math.max(36, (size * view()) / full())
      thumb.style[across ? "width" : "height"] = `${thumbSize}px`
      thumb.style.transform = `translate${across ? "X" : "Y"}(${((size - thumbSize) * at()) / range}px)`
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync)
    }

    // A press on the track jumps there, then the drag carries on from that spot.
    const press = (event: PointerEvent) => {
      const travel = length() - thumbLength()
      const range = full() - view()
      if (travel <= 0) return
      if (event.target !== thumb) {
        const box = bar.getBoundingClientRect()
        const spot = (pointer(event) - (across ? box.left : box.top) - thumbLength() / 2) / travel
        go(range * Math.min(1, Math.max(0, spot)))
      }
      const start = pointer(event)
      const from = at()
      bar.setPointerCapture(event.pointerId)
      bar.setAttribute("data-drag", "")
      event.preventDefault()
      const move = (e: PointerEvent) => go(from + ((pointer(e) - start) * range) / travel)
      const up = () => {
        bar.removeAttribute("data-drag")
        bar.removeEventListener("pointermove", move)
        bar.removeEventListener("pointerup", up)
        bar.removeEventListener("pointercancel", up)
      }
      bar.addEventListener("pointermove", move)
      bar.addEventListener("pointerup", up)
      bar.addEventListener("pointercancel", up)
    }

    // The content's size changes without the scrolling element's: watch
    // each child too, and the children that come and go.
    const sizes = new ResizeObserver(schedule)
    const watch = () => {
      sizes.disconnect()
      sizes.observe(scroll)
      for (const child of Array.from(scroll.children)) sizes.observe(child)
      schedule()
    }
    const children = new MutationObserver(watch)
    children.observe(scroll, { childList: true })
    scroll.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    bar.addEventListener("pointerdown", press)
    watch()
    sync()
    return () => {
      cancelAnimationFrame(frame)
      scroll.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      bar.removeEventListener("pointerdown", press)
      sizes.disconnect()
      children.disconnect()
    }
  }, [target, axis])

  return (
    <div ref={barRef} className={cn(axis === "x" ? "kit-hbar" : "kit-vbar", className)} aria-hidden="true">
      <i ref={thumbRef} />
    </div>
  )
}
