import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../lead.css"
import "./history.css"

// A lead's history while it opens, in the page's own boxes (#510): the History
// heading with the student's name and number under it, the card of entries,
// then the way back.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the history…">
      <SkeletonHeader title={130} subtitle={240} />
      <div className="lr-page">
        <SkeletonBlock height={640} shape="card" className="lh-card" />
        <SkeletonBlock width={232} height={44} shape="pill" />
      </div>
    </SkeletonPage>
  )
}
