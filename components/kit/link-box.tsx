import type { ReactNode, Ref } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * A saved link shown in full (#508 step 1): a small label, then the link in
 * mono on a Lavender Whisper box, broken anywhere so a long one wraps. It
 * shows the link; a ghost button beside the page's other actions opens it.
 * `urlRef` reaches the link's line, so a refused copy can select it.
 */
export function LinkBox({ label, children, className, urlRef }: { label: ReactNode; children: ReactNode; className?: string; urlRef?: Ref<HTMLParagraphElement> }) {
  return (
    <div className={cn("kit-linkbox", className)}>
      <p className="kit-linkbox-label">{label}</p>
      <p ref={urlRef} className="kit-linkbox-url">{children}</p>
    </div>
  )
}
