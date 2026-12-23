import { SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonTool } from "@/components/kit"

import "./interviews.css"

// Interviews while it opens, in the page's own boxes (#510): the title,
// its count and the More button, the row of tools (search, Enrollment year, Change view, Filter),
// then the table's card filling the stage, as the standard table does.
export default function Loading() {
  return (
    <SkeletonPage label="Loading interviews…" fill>
      <SkeletonHeader title={170} count more />
      <div className="kit-st-stage">
        <div className="kit-tools-row" data-table="">
          <SkeletonTool box="search" />
          <SkeletonTool box="year" />
          <SkeletonBlock width={150} height={44} shape="pill" />
          <SkeletonTool box="filter" />
        </div>
        <div className="kit-st">
          <SkeletonBlock shape="card" className="iv-skel-table" />
        </div>
      </div>
    </SkeletonPage>
  )
}
