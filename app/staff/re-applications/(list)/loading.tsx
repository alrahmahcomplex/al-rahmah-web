import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../re-applications.css"

// Re-applications while it opens, in the page's own boxes (#510): the header,
// the reviewed switch, the count, then the table's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading re-applications…">
      <SkeletonHeader title={250} subtitle="min(26rem, 90%)" />
      <div className="ra-stack">
        <SkeletonBlock width={132} height={36} shape="pill" />
        <div className="ra-stack">
          <SkeletonBlock width={160} height={16} />
          <SkeletonBlock height={260} shape="card" />
        </div>
      </div>
    </SkeletonPage>
  )
}
