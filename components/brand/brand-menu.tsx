"use client"

import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react"

import { setLanguage } from "@/app/actions/language"
import { trapTab } from "@/components/guided-form/bottom-sheet"
import { Icon } from "@/components/guided-form/icons"
import { Icon as KitIcon } from "@/components/icons"
import { useSwitchInPlace } from "@/components/page-language"
import type { Language } from "@/lib/language"
import type { CachedPublicPath } from "@/lib/language-state"

import { type BrandCopy } from "./copy"
import { LanguageButtons } from "./language-switch"
import "@/components/guided-form/guided-form.css"

/**
 * Makes the menu button pop with an orange ring (`.menubtn.catch`), as when
 * the language card shrinks into it.
 */
export function catchMenuButton(button: HTMLElement | null) {
  if (!button) return
  button.classList.remove("gf-catch")
  void button.offsetWidth
  button.classList.add("gf-catch")
  window.setTimeout(() => button.classList.remove("gf-catch"), 900)
}

export type BrandMenuProps = {
  language: Language
  labels: BrandCopy
  /** When given, the menu offers "Futa fomu yote": it closes the menu and calls this, which opens the page's Start over sheet. */
  onClearForm?: () => void
  /** The 44px menu button, for the language card's balloon and `catchMenuButton`. */
  buttonRef?: RefObject<HTMLButtonElement | null>
  /**
   * On a page served from Vercel's cache, its public address: with JavaScript
   * the switch changes the page in place, and without it the visitor returns
   * there and the new cookie picks the other copy (components/page-language.tsx).
   */
  returnTo?: CachedPublicPath
  /**
   * The design site's card only: a pick calls this instead of posting to
   * `setLanguage`, so the demo never sets the visitor's `lang` cookie.
   */
  onLanguage?: (language: Language) => void
}

/**
 * The top-right menu: a 44px outlined round button with the kit's three-bar
 * icon, whose bottom line turns orange on hover and while the menu is open,
 * and a small panel with the Kiswahili | English control (it posts to
 * `setLanguage`, so it works before JavaScript loads) and, on pages with a
 * form, the red "clear the whole form" item, which opens the page's Start
 * over sheet (the round Start over button's).
 * Escape and an outside click close it; Tab stays inside while it is open;
 * focus goes back to the button.
 */
export function BrandMenu({ language, labels, onClearForm, buttonRef, returnTo, onLanguage }: BrandMenuProps) {
  const switchInPlace = useSwitchInPlace()
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const ownButton = useRef<HTMLButtonElement | null>(null)
  const button = buttonRef ?? ownButton

  const close = useCallback((focusButton: boolean) => {
    setOpen(false)
    if (focusButton) button.current?.focus()
  }, [button])

  // Opening puts focus on the current language.
  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        close(true)
        return
      }
      if (panel.current) trapTab(event, panel.current)
    }
    const onPointer = (event: MouseEvent) => {
      const path = event.composedPath()
      if (!wrap.current || path.includes(wrap.current)) return
      close(false)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("click", onPointer)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("click", onPointer)
    }
  }, [open, close])

  return (
    <div ref={wrap} className="gf-menuwrap">
      <button
        ref={button}
        type="button"
        className="gf-round gf-menubtn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={labels.menu}
        data-icon-host=""
        onClick={() => (open ? close(true) : setOpen(true))}
      >
        <KitIcon name="menu" />
      </button>
      <div ref={panel} id={menuId} className="gf-menu" role="dialog" aria-modal="false" aria-label={labels.menu} hidden={!open}>
        <p className="m-0 flex items-center gap-1.5 text-[13px] font-semibold text-slate-600">
          <Icon name="globe" small />
          <span>{labels.language}</span>
        </p>
        <form
          action={setLanguage}
          onSubmit={
            onLanguage
              ? (event) => {
                  event.preventDefault()
                  const picked = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value")
                  if (picked === "sw" || picked === "en") onLanguage(picked)
                }
              : returnTo
                ? switchInPlace
                : undefined
          }
        >
          {returnTo ? <input type="hidden" name="return_to" value={returnTo} /> : null}
          <LanguageButtons language={language} label={labels.language} size="menu" />
        </form>
        {onClearForm && (
          <>
            <hr className="my-0.5 w-full border-0 border-t border-blue-600/22" />
            <button
              type="button"
              className="flex min-h-11 w-full items-center gap-2.5 rounded-[14px] border-0 bg-transparent px-3 text-left text-[15px] font-semibold text-[#c81e1e] outline-none hover:bg-red-50 focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)"
              onClick={() => {
                close(true)
                onClearForm()
              }}
            >
              <Icon name="trash" />
              <span>{labels.clearForm}</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
