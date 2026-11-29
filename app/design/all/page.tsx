import type { Metadata } from "next"

import { KitPage } from "../_kit/kit-page"

export const metadata: Metadata = { title: "Every part" }

// Every part on one page, card for card, in the catalogue's groups: the
// Design system page as it was before each part got its own page (the design
// docs, 29 Nov 2026). Not in the sidebar. The browser tests of the kit's
// parts run here. Static.
export default function EveryPartPage() {
  return <KitPage />
}
