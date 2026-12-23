"use client"

import { useLayoutEffect, useRef, type RefObject } from "react"
import { Toaster as Sonner, toast as sonnerToast } from "sonner"

import { Icon, type IconName } from "@/components/icons"

import type { NoteTone } from "./details"
import "./kit.css"

// The app's one toast: sonner, drawn as a tinted note at the bottom centre.
// Only this file imports sonner (eslint.config.mjs). Its toasts carry this id,
// so they show only in this Toaster.
const TOASTER_ID = "kit"
const DURATION = 2600

// 24px up, or above the home indicator when that is taller.
const SAFE_BOTTOM = "max(24px, env(safe-area-inset-bottom, 0px))"

let shown: string | number | undefined

/**
 * Where the toasts appear: at the bottom, one at a time, in the middle of
 * `within`, the page area, however wide the sidebar beside it is. The `Shell`
 * mounts it with its stage (staff, agents, the design site); a public page
 * without the shell mounts its own (the Admission form, the Discount code
 * pages), in the middle of the window.
 */
export function Toaster({ within }: { within?: RefObject<HTMLElement | null> }) {
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const area = within?.current
    const box = place.current
    if (!area || !box || typeof ResizeObserver === "undefined") return
    // The area moves only as its width changes: the sidebar folds, opens or is dragged, or the window is resized.
    const follow = () => {
      const { left, right } = area.getBoundingClientRect()
      box.style.setProperty("--kit-toast-left", `${left}px`)
      box.style.setProperty("--kit-toast-right", `${document.documentElement.clientWidth - right}px`)
    }
    follow()
    const watch = new ResizeObserver(follow)
    watch.observe(area)
    window.addEventListener("resize", follow)
    return () => {
      watch.disconnect()
      window.removeEventListener("resize", follow)
    }
  }, [within])
  return (
    <div ref={place} className="kit-toasts">
      <Sonner
        id={TOASTER_ID}
        position="bottom-center"
        visibleToasts={1}
        duration={DURATION}
        offset={{ bottom: SAFE_BOTTOM }}
        mobileOffset={{ bottom: SAFE_BOTTOM }}
        className="kit-toaster"
        // No Alt+T: these toasts hold nothing to reach.
        hotkey={[]}
      />
    </div>
  )
}

/** The note's tones: `info` for news, `good` for a save, `wait` for a warning, `bad` for a failure. */
export type ToastTone = NoteTone

const TOAST_ICON: Record<ToastTone, IconName> = { info: "info", good: "check", wait: "alert", bad: "alert" }

/**
 * Confirms a save that closed its sheet, or tells of a failure (DESIGN.md,
 * Toasts): one sentence, what happened and anything the person must do next,
 * on a faint tint with a thin line in its tone's colour. It leaves after
 * 2.6s; a new toast replaces the one showing. A `bad` toast is an alert; the
 * others are read out politely.
 */
export function toast(message: string, { tone = "info" }: { tone?: ToastTone } = {}) {
  if (shown !== undefined) sonnerToast.dismiss(shown)
  shown = sonnerToast.custom(
    () => (
      <div role={tone === "bad" ? "alert" : "status"} className="kit-toast" data-tone={tone === "info" ? undefined : tone}>
        <Icon name={TOAST_ICON[tone]} size={16} />
        <span>{message}</span>
      </div>
    ),
    { toasterId: TOASTER_ID, duration: DURATION },
  )
}
