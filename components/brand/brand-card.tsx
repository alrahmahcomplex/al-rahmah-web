import Image from "next/image"
import type { ReactNode } from "react"
import "@/components/guided-form/guided-form.css"

import { cn } from "@/lib/utils"

import "@/components/kit/kit.css"

// The public pages' frame and card (#508 step 8). Server components with no
// client code, so the cached pages (the landing page, forgot password) and
// the pages that must render with Supabase down can use them.

/** A public page's edges: 16px, then 32px at the sides and 24px above and below from 640px. */
export const PUBLIC_EDGES = "px-4 py-4 sm:px-8 sm:py-6"

/**
 * A public page: the full-height page on the public wash (--gf-public-wash,
 * fixed while the page scrolls). Give `lang` when the page renders a language
 * of its own. `layout` gives it the public edges and its column:
 * - `centre`: one card in the middle (`PublicCentre`), with a line above or
 *   under it, such as the language switch and Staff sign-in (the landing
 *   page, 404 and 500).
 * - `column`: the form's 480px column, parts 16px apart (the Discount code);
 *   `wide`, the same at 640px (the Discount code account).
 * Without one, the page's own layout goes in `className`.
 */
export function PublicPage({ lang, layout, className, children }: { lang?: string; layout?: PublicLayout; className?: string; children: ReactNode }) {
  return (
    <main lang={lang} className={publicPageLook(layout, className)}>
      {layout === "column" || layout === "wide" ? <PublicColumn wide={layout === "wide"}>{children}</PublicColumn> : children}
    </main>
  )
}

type PublicLayout = "centre" | "column" | "wide"

/**
 * The classes PublicPage gives its `<main>`, for a page that renders its own
 * (`PageMain`, which switches language in place: the forgot-password card).
 * A `column` or `wide` page puts its parts in `PublicColumn` itself.
 */
export function publicPageLook(layout?: PublicLayout, className?: string) {
  return cn("min-h-dvh", PUBLIC_WASH, layout && PUBLIC_EDGES, layout === "centre" && "flex flex-col items-center", className)
}

/** The middle of a `centre` public page: the card, centred in the height left, 24px above and below. */
export function PublicCentre({ children }: { children: ReactNode }) {
  return <div className="flex w-full flex-1 flex-col items-center justify-center py-6">{children}</div>
}

/** A public form's column: 480px (640px `wide`), centred, its parts 16px apart. For a page that renders its own `<main>` (the Admission form). */
export function PublicColumn({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={cn("mx-auto flex w-full min-w-0 flex-col gap-4", wide ? "max-w-[640px]" : "max-w-[480px]")}>{children}</div>
}

/** The public wash on a page that renders its own `<main>` (one that switches language in place). */
export const PUBLIC_WASH = "bg-gf-paper bg-(image:--gf-public-wash) bg-fixed"

/**
 * The sign-in card: 400px on white with the indigo lift, 40px corners (50px
 * from 640px), the logo at 130px and the AL-RAHMAH COMPLEX band, then the
 * contents kept at 288px so the extra width is white space on each side. On
 * a phone the card fills the screen and the contents fill the card. The 404
 * and 500 leave out the logo and band (`plain`). `big` spaces a big card's
 * parts (the landing page, 404 and 500): 32px apart, centred with their words, a picture 12px
 * above the title, an error's reference 14px under its button. Without
 * `big` the card spaces a sign-in page's parts (kit-signstack): 20px apart,
 * so the title sits 20px over the form; a QuietLink (Forgot your password?)
 * 4px under the part above, centred; a CardPart at the foot (Sign up) 16px
 * under, its words centred.
 */
export function BrandCard({ plain, wide, big, className, children }: { plain?: boolean; wide?: boolean; big?: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex w-[400px] max-w-full shrink-0 flex-col items-center rounded-[40px] bg-gf-paper px-8 py-[40px] shadow-(--gf-lift) sm:rounded-[50px]",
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
          <span className="gf-badge gf-badge-band mb-4">AL-RAHMAH COMPLEX</span>
        )}
        <div className={cn("flex w-full flex-col", big ? "kit-bigstack" : "kit-signstack")}>{children}</div>
      </div>
    </div>
  )
}
