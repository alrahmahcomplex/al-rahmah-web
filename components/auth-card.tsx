import type { ReactNode } from "react"

import { BrandCard } from "@/components/brand/brand-card"
import { LanguageSwitch } from "@/components/brand/language-switch"
import { PageMain } from "@/components/page-language"
import type { Language } from "@/lib/language"
import type { CachedPublicPath } from "@/lib/language-state"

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
  const className = "relative flex min-h-dvh w-full flex-col items-center bg-gradient-to-br from-blue-50 via-blue-100/50 to-white p-4 sm:p-8"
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

export function AuthHeading({ children, intro }: { children: ReactNode; intro?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col items-center gap-2 text-center">
      <h1 className="font-exo text-2xl font-extrabold italic text-blue-600">{children}</h1>
      {intro && <p className="font-exo text-[13px] text-slate-600">{intro}</p>}
    </div>
  )
}
