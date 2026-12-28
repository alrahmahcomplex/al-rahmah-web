import { SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonTool } from "@/components/kit"

import "./audit.css"

// Audit while it opens, in the page's own boxes (#510): the title and its
// count, the row of tools (search, Change view, Filter), then the table's
// card filling the stage, as the standard table does.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the audit…" fill>
      <SkeletonHeader title={80} count />
      <div className="kit-st-stage">
        <div className="kit-tools-row" data-table="">
          <SkeletonTool box="search" />
          <SkeletonBlock width={150} height={44} shape="pill" />
          <SkeletonTool box="filter" />
        </div>
        <div className="kit-st">
          <SkeletonBlock shape="card" className="au-skel-table" />
        </div>
      </div>
    </SkeletonPage>
  )
}
