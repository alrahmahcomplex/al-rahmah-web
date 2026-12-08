import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../../interviews/interviews.css"
import "../agents.css"

// An agent's record while it opens (#670), in its own boxes: the round Back,
// the name with its count, Details, Edit agent and More; the key facts strip;
// the search, the Enrollment year box and Filter; the table's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the Marketing Agent…">
      <SkeletonHeader back title={260} count actions={[96, 112, 76]} actionHeight={36} />
      <SkeletonBlock height={84} shape="card" className="ag-rec-facts" />
      <div className="iv-stack">
        <div className="iv-toolbar">
          <SkeletonBlock height={44} shape="pill" className="iv-search" />
          <SkeletonBlock height={44} shape="pill" className="ag-skel-status" />
          <SkeletonBlock width={44} height={44} shape="pill" />
        </div>
        <SkeletonBlock height={420} shape="card" />
      </div>
    </SkeletonPage>
  )
}
