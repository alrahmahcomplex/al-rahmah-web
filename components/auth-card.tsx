import type { ReactNode } from "react"

import { BrandCard, PUBLIC_WASH } from "@/components/brand/brand-card"
import { LanguageSwitch } from "@/components/brand/language-switch"
import { PageMain } from "@/components/page-language"
import type { Language } from "@/lib/language"
import type { CachedPublicPath } from "@/lib/language-state"
import { cn } from "@/lib/utils"

// The card every sign-in page uses (#264): /auth, /auth/forgot-password,
// and the pages the set-password and reset emails open. The language switch
// sits above it, centred; the logo and name sit inside it, so moving between
// these pages looks like the card's contents changing.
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
  const className = cn("relative flex min-h-dvh w-full flex-col items-center p-4 sm:p-8", PUBLIC_WASH)
  const content = (
    <>
      <LanguageSwitch language={language} returnTo={returnTo} inPlace={!!returnTo} className="shrink-0" />
      <div className="flex w-full flex-1 items-center justify-center py-6">
        <BrandCard>{children}</BrandCard>
      </div>
    </>
  )
  return returnTo ? (
    <PageMain language={language} className={className}>
      {content}
    </PageMain>
  ) : (
    <main lang={language} className={className}>
      {content}
    </main>
  )
}
