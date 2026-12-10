import type { ReactNode } from "react"

import { BrandCard, PublicCentre, PublicPage, publicPageLook } from "@/components/brand/brand-card"
import { LanguageSwitch } from "@/components/brand/language-switch"
import { PageMain } from "@/components/page-language"
import type { Language } from "@/lib/language"
import type { CachedPublicPath } from "@/lib/language-state"

// The card every sign-in page uses (#264): /auth, /auth/forgot-password,
// and the pages the set-password and reset emails open. The language switch
// sits above it, centred; the logo and name sit inside it, so moving between
// these pages looks like the card's contents changing. The kit public page
// (`centre`) gives the edges, and the card spaces its own parts.
//
// A page served from Vercel's cache passes its public address as `returnTo`,
// and its language switch then works in place (components/page-language.tsx).
export function AuthCard({
  language,
  returnTo,
  children,
}: {
  language: Language
  returnTo?: CachedPublicPath
  children: ReactNode
}) {
  const content = (
    <>
      <LanguageSwitch language={language} returnTo={returnTo} inPlace={!!returnTo} className="shrink-0" />
      <PublicCentre>
        <BrandCard>{children}</BrandCard>
      </PublicCentre>
    </>
  )
  return returnTo ? (
    <PageMain language={language} className={publicPageLook("centre")}>
      {content}
    </PageMain>
  ) : (
    <PublicPage lang={language} layout="centre">
      {content}
    </PublicPage>
  )
}
