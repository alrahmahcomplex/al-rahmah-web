import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../../interviews/interviews.css"
import "../agents.css"

// Marketing Agents while it opens, in the list's own boxes (#510, #669): the
// title and its count with Import, Send invites and Add agent; the search,
// the Status box and Filter; the table's card and the count under it.
export default function Loading() {
  return (
    <SkeletonPage label="Loading Marketing Agents…">
      <SkeletonHeader title={260} count actions={[100, 140, 132]} actionHeight={36} />
      <div className="iv-stack">
        <div className="iv-toolbar">
          <SkeletonBlock height={44} shape="pill" className="iv-search" />
          <SkeletonBlock height={44} shape="pill" className="ag-skel-status" />
          <SkeletonBlock width={44} height={44} shape="pill" />
        </div>
        <SkeletonBlock height={640} shape="card" />
        <div className="kit-lfoot">
          <SkeletonBlock width={240} height={20} />
        </div>
      </div>
    </SkeletonPage>
  )
}
