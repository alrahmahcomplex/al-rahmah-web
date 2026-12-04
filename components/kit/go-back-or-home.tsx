"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import type { ReactNode } from "react"

import { Button, ButtonLink, type ButtonSize } from "./button"
import { useCameFromApp } from "./use-came-from-app"

export type GoBackOrHomeProps = {
  /** Where Home is: "/staff" for staff pages, "/" for the public site. */
  homeHref: string
  /** The words when the page was reached from the app ("Go back"). */
  backLabel?: ReactNode
  /** The words when it was opened directly ("Go to Home"). */
  homeLabel?: ReactNode
  /** Counts only a page before it under this path, such as "/staff" (useCameFromApp). */
  within?: string
  size?: ButtonSize
  /**
   * Draws no kit button, only `className`: for the public pages, whose orange
   * button keeps the landing page's look.
   */
  bare?: boolean
  className?: string
  /** Shows one case whatever the tab holds, for the design site's examples. */
  cameFromApp?: boolean
  /** Runs in place of going back, for the design site's examples, which must not leave the page. */
  onBack?: () => void
}

/**
 * The Go button of a page that does not exist (#509): reached from a page of
 * the app in this tab, it says Go back and returns there, as the browser's
 * back arrow does, so filters and scroll are as they were left; opened
 * directly, it says Go to Home and opens Home. Drawn on the server as the
 * Home link.
 */
export function GoBackOrHome({
  homeHref,
  backLabel = "Go back",
  homeLabel = "Go to Home",
  within,
  size,
  bare,
  className,
  cameFromApp,
  onBack,
}: GoBackOrHomeProps) {
  const router = useRouter()
  const cameIn = useCameFromApp({ within })
  if (cameFromApp ?? cameIn) {
    const back = onBack ?? (() => router.back())
    return bare ? (
      <button type="button" onClick={back} className={className}>
        {backLabel}
      </button>
    ) : (
      <Button size={size} onClick={back} className={className}>
        {backLabel}
      </Button>
    )
  }
  return bare ? (
    <Link href={homeHref} className={className}>
      {homeLabel}
    </Link>
  ) : (
    <ButtonLink href={homeHref} size={size} className={className}>
      {homeLabel}
    </ButtonLink>
  )
}
