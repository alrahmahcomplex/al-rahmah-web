import Image from "next/image"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

// The public pages' frame and card (#508 step 8). Server components with no
// client code, so the cached pages (the landing page, forgot password) and
// the pages that must render with Supabase down can use them.

/**
 * A public page: the full-height page on the public wash (--gf-public-wash,
 * fixed while the page scrolls). The page's own layout goes in `className`.
 * Give `lang` when the page renders a language of its own.
 */
export function PublicPage({ lang, className, children }: { lang?: string; className?: string; children: ReactNode }) {
  return (
    <main lang={lang} className={cn("min-h-dvh bg-white bg-(image:--gf-public-wash) bg-fixed", className)}>
      {children}
    </main>
  )
}

/** The public wash on a page that renders its own `<main>` (one that switches language in place). */
export const PUBLIC_WASH = "bg-white bg-(image:--gf-public-wash) bg-fixed"

/**
 * The sign-in card: 400px on white with the indigo lift, 40px corners (50px
 * from 640px), the logo at 130px and the AL-RAHMAH COMPLEX band, then the
 * contents kept at 288px so the extra width is white space on each side. On
 * a phone the card fills the screen and the contents fill the card. The 404
 * and 500 leave out the logo and band (`plain`).
 */
export function BrandCard({ plain, wide, className, children }: { plain?: boolean; wide?: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex w-[400px] max-w-full shrink-0 flex-col items-center rounded-[40px] bg-white px-8 py-[40px] shadow-[0_30px_80px_-15px] shadow-blue-600/25 sm:rounded-[50px]",
        className,
      )}
    >
      {!plain && (
        <div className="mb-5 shrink-0">
          <Image src="/Al-Rahmah_Official_Logo.svg" alt="Al-Rahmah Logo" width={140} height={140} className="h-auto w-[130px] object-contain" priority />
        </div>
      )}
      <div className={cn("flex w-full flex-col items-center", !wide && "max-w-[288px]")} data-auth-card-contents>
        {!plain && (
          <div className="mb-4 flex h-11 w-full items-center justify-center rounded-full bg-blue-600 shadow-sm">
            <span className="font-exo text-[16px] font-extrabold uppercase italic tracking-[1px] text-white">AL-RAHMAH COMPLEX</span>
          </div>
        )}
        <div className="flex w-full flex-col">{children}</div>
      </div>
    </div>
  )
}
