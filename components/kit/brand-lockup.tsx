import Image from "next/image"
import type { Ref } from "react"

import "./brand-lockup.css"

/**
 * The round logo and the school's name over the site's name (Admissions
 * Portal), at the top of the sidebar and on the bare shell. Where they sit is
 * the shell's: this part draws them.
 */
export function BrandLockup({ subtitle, nameRef }: { subtitle: string; nameRef?: Ref<HTMLDivElement> }) {
  return (
    <>
      <Image className="kit-logo" src="/brand/logo-round.png" alt="" width={36} height={36} priority />
      <div ref={nameRef} className="kit-brandname">
        <b>Al-Rahmah Complex</b>
        <small>{subtitle}</small>
      </div>
    </>
  )
}
