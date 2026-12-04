import { Bento, SkeletonBlock, SkeletonPage } from "@/components/kit"

import "../lead.css"

// Request reopening while it opens, in the record's own boxes (#510): the
// lead's header with its round Back, the request card, then the Student and
// Parent or guardian cards.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the reopening request…" className="lr-page">
      <div className="lr-head">
        <div className="lr-head-who">
          <SkeletonBlock width={40} height={40} shape="pill" className="lr-back" />
          <SkeletonBlock width={48} height={48} shape="pill" />
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <SkeletonBlock width={280} height={32} className="max-w-full" />
            <SkeletonBlock width={360} height={16} className="max-w-full" />
          </div>
        </div>
      </div>
      <SkeletonBlock height={317} shape="card" />
      <Bento columns={2}>
        <SkeletonBlock height={225} shape="card" />
        <SkeletonBlock height={225} shape="card" />
      </Bento>
    </SkeletonPage>
  )
}
