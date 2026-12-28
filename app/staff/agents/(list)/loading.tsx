import { SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonTool } from "@/components/kit"

import "../agents.css"

// Marketing Agents while it opens, in the page's own boxes (#510, #818): the
// title, its count, More, Send invites and Add agent, the row of tools
// (search, Change view, Filter), then the table's card filling the stage, as
// the standard table does.
export default function Loading() {
  return (
    <SkeletonPage label="Loading Marketing Agents…" fill>
      <SkeletonHeader title={260} count more actions={[140, 132]} />
      <div className="kit-st-stage">
        <div className="kit-tools-row" data-table="">
          <SkeletonTool box="search" />
          <SkeletonBlock width={150} height={44} shape="pill" />
          <SkeletonTool box="filter" />
        </div>
        <div className="kit-st">
          <SkeletonBlock shape="card" className="ag-skel-table" />
        </div>
      </div>
    </SkeletonPage>
  )
}
