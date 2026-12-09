import type { Language } from "@/lib/language"
import { PUBLIC_ORIGIN } from "@/lib/site-hosts"

// Words for the brand top bar, its menu and the first-visit language card.
// Swahili and English from the approved prototype (concept C, v2.6 to v2.10).

export type BrandCopy = {
  /** aria-label of the logo link. */
  home: string
  /** aria-label of the menu button. */
  menu: string
  /** Label above the language control, and the control's group name. */
  language: string
  clearForm: string
}

export const BRAND_COPY: Record<Language, BrandCopy> = {
  sw: {
    home: "Al-Rahmah: ukurasa wa nyumbani",
    menu: "Menyu",
    language: "Lugha",
    clearForm: "Futa fomu yote",
  },
  en: {
    home: "Al-Rahmah home page",
    menu: "Menu",
    language: "Language",
    clearForm: "Clear the whole form",
  },
}

/** Each language option names itself in its own language. */
export const LANGUAGE_OPTIONS: readonly { lang: Language; label: string }[] = [
  { lang: "sw", label: "Kiswahili" },
  { lang: "en", label: "English" },
]

export const BADGE_TEXT = {
  schools: "AL-RAHMAH SCHOOLS",
  complex: "AL-RAHMAH COMPLEX",
} as const

export type BadgeVariant = keyof typeof BADGE_TEXT

/** The school's public website, opened by the logo. */
export const HOME_URL = `${PUBLIC_ORIGIN}/`

export type LanguagePromptCopy = {
  heading: string
  body: string
  hint: string
}

// The card speaks Swahili. Only the "Continue in English" button is in English.
// A pick folds the card straight back into the menu button, so it never changes language.
export const LANGUAGE_PROMPT_COPY: LanguagePromptCopy = {
  heading: "Karibu!",
  body: "Chagua lugha ya fomu hii.",
  hint: "Unaweza kubadilisha lugha baadaye kwenye Menyu.",
}

export const LANGUAGE_PROMPT_PICKS: Record<Language, string> = {
  sw: "Endelea kwa Kiswahili",
  en: "Continue in English",
}
