import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../seats.css"

// Import current students while it opens, in the page's own boxes (#510): the
// header, then the template card and the upload card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the import of current students…">
      <SkeletonHeader title={300} subtitle={["min(40rem, 100%)", "min(20rem, 60%)"]} />
      <div className="st-import">
        <SkeletonBlock height={190} shape="card" />
        <SkeletonBlock height={308} shape="card" />
      </div>
    </SkeletonPage>
  )
}
