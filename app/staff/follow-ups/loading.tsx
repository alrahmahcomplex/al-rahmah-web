import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./follow-ups.css"

// Follow-ups while it opens, in the page's own boxes (#510): the header, then
// the Overdue and Upcoming cards.
export default function Loading() {
  return (
    <SkeletonPage label="Loading follow-ups…">
      <SkeletonHeader title={180} />
      <div className="fu-stack">
        <SkeletonBlock height={480} shape="card" />
        <SkeletonBlock height={320} shape="card" />
      </div>
    </SkeletonPage>
  )
}
