"use client"

import Image from "next/image"
import Link from "next/link"

import { cn } from "@/lib/utils"

import "./agents-parts.css"
import { BackButton } from "./back-button"
import "./kit.css"

export type TopBarHomeOrBackProps = {
  /** When true, draws the 40px round logo link to `homeHref`; otherwise a 40px Back button. */
  onHome: boolean
  homeHref: string
  homeLabel: string
  backLabel: string
  /** Where Back goes when no page of the site comes before this one in the tab; Home if omitted. */
  backFallbackHref?: string
  /** Hide the round logo at desktop widths (>=861px) where the sidebar already holds it. */
  phoneOnlyLogo?: boolean
  onBack?: () => void
  className?: string
}

/**
 * The top bar's logo↔back swap (prototype v5, #539): on Home a 40px round
 * logo link (hidden on wide screens when the sidebar is visible), on every
 * other page the 40px Round Back (`BackButton`): to the page before it in
 * the tab when that page is the site's, otherwise to `backFallbackHref`.
 */
export function TopBarHomeOrBack({
  onHome,
  homeHref,
  homeLabel,
  backLabel,
  backFallbackHref,
  phoneOnlyLogo = true,
  onBack,
  className,
}: TopBarHomeOrBackProps) {
  if (onHome) {
    return (
      <Link
        href={homeHref}
        aria-label={homeLabel}
        data-phone-only={phoneOnlyLogo ? "" : undefined}
        className={cn("kit-tb-home", className)}
      >
        <Image src="/brand/logo-round.png" alt="" width={34} height={34} priority />
      </Link>
    )
  }

  return <BackButton fallback={backFallbackHref ?? homeHref} label={backLabel} size={40} className={className} onBack={onBack} />
}
