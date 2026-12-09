import { Bento, RecordHeaderSkeleton, SkeletonBlock, SkeletonPage } from "@/components/kit"

import "../lead.css"

// Request reopening while it opens, in the record's own boxes (#510): the
// lead's header with its round Back, the request card, then the Student and
// Parent or guardian cards.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the reopening request…" className="lr-page">
      <RecordHeaderSkeleton />
      <SkeletonBlock height={317} shape="card" />
      <Bento columns={2}>
        <SkeletonBlock height={225} shape="card" />
        <SkeletonBlock height={225} shape="card" />
      </Bento>
    </SkeletonPage>
  )
}
