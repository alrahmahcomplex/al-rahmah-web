import { Bento, SkeletonBlock, SkeletonPage } from "@/components/kit"

import "../lead.css"

// A lead while it opens, in the record's own boxes (#510): the header (the
// round Back, a disc where the student's initials will be, the name, the
// Admission Number line, History and More), the next step card, the bar of
// section tabs, then the cards two by two.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the application…" className="lr-page">
      <div className="lr-head">
        <div className="lr-head-who">
          <SkeletonBlock width={40} height={40} shape="pill" className="lr-back" />
          <SkeletonBlock width={48} height={48} shape="pill" />
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <SkeletonBlock width={280} height={32} className="max-w-full" />
            <SkeletonBlock width={360} height={16} className="max-w-full" />
          </div>
        </div>
        <div className="lr-head-act">
          <SkeletonBlock width={88} height={36} shape="pill" />
          <SkeletonBlock width={68} height={36} shape="pill" />
        </div>
      </div>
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
