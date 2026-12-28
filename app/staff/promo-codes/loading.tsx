import { SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonTool } from "@/components/kit"

import "./promo-codes.css"

// Promo codes while it opens, in the page's own boxes (#510): the title, its
// count, the More button and New Promo code, the row of tools (search, Change view, Filter),
// then the table's card filling the stage, as the standard table does.
export default function Loading() {
  return (
    <SkeletonPage label="Loading Promo codes…" fill>
      <SkeletonHeader title={200} count more actions={[168]} />
      <div className="kit-st-stage">
        <div className="kit-tools-row" data-table="">
          <SkeletonTool box="search" />
          <SkeletonBlock width={150} height={44} shape="pill" />
          <SkeletonTool box="filter" />
        </div>
        <div className="kit-st">
          <SkeletonBlock shape="card" className="pc-skel-table" />
        </div>
      </div>
    </SkeletonPage>
  )
}
