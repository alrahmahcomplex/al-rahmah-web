"use client"

import { useRef, type RefObject } from "react"

import { DocumentLanguage } from "@/components/document-language"
import { RoundLogo } from "@/components/kit/brand-lockup"
import { SyncPageLanguage, useLanguageChosen } from "@/components/page-language"
import type { Language } from "@/lib/language"
import type { CachedPublicPath } from "@/lib/language-state"
import { cn } from "@/lib/utils"

import { BrandMenu } from "./brand-menu"
import { BADGE_TEXT, BRAND_COPY, HOME_URL, type BadgeVariant, type BrandCopy } from "./copy"
import { LanguagePrompt } from "./language-prompt"
import "@/components/guided-form/guided-form.css"

export type BrandTopBarProps = {
  /** "schools" on parent-facing pages, "complex" on staff- and agent-facing ones. */
  variant: BadgeVariant
  language: Language
  /** When given, the menu offers "Futa fomu yote" and calls this; the page opens its Start over sheet. */
  onClearForm?: () => void
  /** Overrides for the words in `BRAND_COPY[language]`. */
  labels?: Partial<BrandCopy>
  /** Show the first-visit language card (pass `await languagePromptNeeded()`). */
  showLanguagePrompt?: boolean
  /** The menu button, if the page needs it too (e.g. its own `LanguagePrompt`). */
  menuButtonRef?: RefObject<HTMLButtonElement | null>
  /** On a page served from Vercel's cache, its public address (see `BrandMenu`). */
  returnTo?: CachedPublicPath
  /** The design site's card only: a pick calls this, and the page's own language is left alone (see `BrandMenu`). */
  onLanguage?: (language: Language) => void
  className?: string
}

/**
 * The bar above the card on public form pages: the round logo linking to
 * alrahmahcomplex.or.tz, the indigo badge, and the menu that holds the
 * language control. Grid 44px | 1fr | 44px. It also keeps `<html lang>` in
 * step with the page, as `LanguageSwitch` did.
 */
export function BrandTopBar({
  variant,
  language,
  onClearForm,
  labels,
  showLanguagePrompt = false,
  menuButtonRef,
  returnTo,
  onLanguage,
  className,
}: BrandTopBarProps) {
  // A pick made on this page load set the cookie, so a copy built for no
  // cookie, brought back from the router's cache, doesn't ask again.
  const chosen = useLanguageChosen()
  const ownRef = useRef<HTMLButtonElement | null>(null)
  const buttonRef = menuButtonRef ?? ownRef
  const words = { ...BRAND_COPY[language], ...labels }

  return (
    <header className={cn("gf-top", className)}>
      {/* The design site's card (onLanguage) leaves the page's language alone. */}
      {onLanguage ? null : <DocumentLanguage language={language} />}
      {/* A page rendered per request reads the cookie, so it reports the language. */}
      {returnTo || onLanguage ? null : <SyncPageLanguage language={language} />}
      <a className="gf-mark-link" href={HOME_URL} aria-label={words.home}>
        <RoundLogo size={44} />
      </a>
      <span className="gf-badge">{BADGE_TEXT[variant]}</span>
      <BrandMenu language={language} labels={words} onClearForm={onClearForm} buttonRef={buttonRef} returnTo={returnTo} onLanguage={onLanguage} />
      {/* Always mounted: it reads `show` once, so the cookie that setLanguage sets
          mid-confirmation doesn't cut the confirmation or the shrink short. */}
      <LanguagePrompt show={showLanguagePrompt && !chosen} language={language} menuButtonRef={buttonRef} inPlace={!!returnTo} />
    </header>
  )
}
