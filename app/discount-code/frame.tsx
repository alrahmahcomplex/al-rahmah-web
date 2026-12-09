import type { ReactNode } from "react"

import { PublicPage } from "@/components/brand/brand-card"
import type { Language } from "@/lib/language"
import { cn } from "@/lib/utils"

// The frame of every Discount code page (concept C): the public wash and
// one column. The brand top bar and the card go inside. Reads nothing and
// holds no server code, so the registration form (a client component) and
// the registration page (which must render with Supabase down) use it too.

// The card: 32px corners on phones, 40px from 640px, the indigo lift.
export const CARD = "rounded-[32px] bg-white px-5 py-6 shadow-[0_30px_80px_-15px_rgb(9_0_187/0.25)] max-[330px]:px-3 sm:rounded-[40px] sm:px-7 sm:py-8"

export function DiscountCodeFrame({ language, wide = false, children }: { language: Language; wide?: boolean; children: ReactNode }) {
  return (
    <PublicPage lang={language} className="px-4 py-4 sm:px-8 sm:py-6">
      <div className={cn("mx-auto flex w-full min-w-0 flex-col gap-4", wide ? "max-w-[640px]" : "max-w-[480px]")}>{children}</div>
    </PublicPage>
  )
}
