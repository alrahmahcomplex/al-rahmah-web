import { BrandLockup } from "@/components/kit/brand-lockup"
import type { ReactNode } from "react"

import "@/components/kit/rise.css"
import "./new-shell.css"

/**
 * The shell with nothing to go to yet (design site, prototype v6): the white
 * frame, the brand in the top bar where the toggle and search would be, and
 * the outlined stage with its page centred. For a page shown before anyone
 * may go further, such as the design site's lock screen. Static: no session,
 * no cookies.
 */
export function BareShell({ brandSubtitle, children }: { brandSubtitle: string; children: ReactNode }) {
  return (
    <div className="ns" data-shell="new" data-bare="">
      <div className="ns-main">
        <header className="ns-tb">
          <div className="ns-brand">
            <BrandLockup subtitle={brandSubtitle} />
          </div>
        </header>
        <div className="ns-stage">
          <div className="ns-scroll" data-stage-scroll="">
            <main className="ns-page ns-page-centre" data-rise="page">{children}</main>
          </div>
        </div>
      </div>
    </div>
  )
}
