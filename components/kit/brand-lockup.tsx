import Image from "next/image"
import type { Ref } from "react"

import { cn } from "@/lib/utils"

import "./brand-lockup.css"

/**
 * The round logo and the school's name over the site's name (Admissions
 * Portal), at the top of the sidebar and on the bare shell. Where they sit is
 * the shell's: this part draws them.
 */
/**
 * The school's round logo, in its three sizes: 36px with a thin Line ring in
 * the sidebar's lockup, 34px bare in a top bar's Home link (the agents app),
 * and 44px with the ring in the public pages' brand top bar (40px under
 * 380px, from the guided form's CSS). Decorative: the link around it, or the
 * name beside it, says what it is.
 */
export function RoundLogo({ size = 36, className }: { size?: 34 | 36 | 44; className?: string }) {
  const look = size === 44 ? "gf-mark" : size === 34 ? "kit-logo-34" : "kit-logo"
  return <Image className={cn(look, className)} src="/brand/logo-round.png" alt="" width={size} height={size} priority />
}

export function BrandLockup({ subtitle, nameRef }: { subtitle: string; nameRef?: Ref<HTMLDivElement> }) {
  return (
    <>
      <RoundLogo />
      <div ref={nameRef} className="kit-brandname">
        <b>Al-Rahmah Complex</b>
        <small>{subtitle}</small>
      </div>
    </>
  )
}
