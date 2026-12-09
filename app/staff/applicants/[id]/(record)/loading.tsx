import { Bento, RecordHeaderSkeleton, SkeletonBlock, SkeletonPage } from "@/components/kit"

import "../lead.css"

// A lead while it opens, in the record's own boxes (#510): the header (the
// round Back, a disc where the student's initials will be, the name, the
// Admission Number line, History and More), the next step card, the bar of
// section tabs, then the cards two by two.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the application…" className="lr-page">
      <RecordHeaderSkeleton actions={[88, 68]} />
      <SkeletonBlock height={91} shape="card" />
      <SkeletonBlock height={48} shape="pill" />
      <Bento columns={2}>
        <SkeletonBlock height={426} shape="card" />
        <SkeletonBlock height={426} shape="card" />
        <SkeletonBlock height={217} shape="card" />
        <SkeletonBlock height={217} shape="card" />
      </Bento>
    </SkeletonPage>
  )
}
