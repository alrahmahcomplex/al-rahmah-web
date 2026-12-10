import type { ReactNode } from "react"

import { PublicPage } from "@/components/brand/brand-card"
import type { Language } from "@/lib/language"

// The frame of every Discount code page (concept C): the public wash and
// one column. The brand top bar and the card go inside. Reads nothing and
// holds no server code, so the registration form (a client component) and
// the registration page (which must render with Supabase down) use it too.

export function DiscountCodeFrame({ language, wide = false, children }: { language: Language; wide?: boolean; children: ReactNode }) {
  return (
    <PublicPage lang={language} layout={wide ? "wide" : "column"}>
      {children}
    </PublicPage>
  )
}
