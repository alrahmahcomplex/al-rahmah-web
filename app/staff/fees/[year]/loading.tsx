import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../fees.css"

// One year's fee schedule while it opens, in the page's own boxes (#510): the
// way back, the header with Delete, the amounts' Edit bar (the kit's ReadWithEdit), the amounts'
// cards, then the academic year.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the fee schedule…">
      <SkeletonBlock width={56} height={18} className="fs-skel-back" />
      <SkeletonHeader title={280} actions={[98]} actionHeight={36} />
      <div className="fs-stack">
        <div className="kit-rwe">
          <div className="kit-rwe-bar">
            <SkeletonBlock width={121} height={36} shape="pill" />
          </div>
          <div className="fs-stack">
            <SkeletonBlock height={373} shape="card" />
            <SkeletonBlock height={252} shape="card" />
            <SkeletonBlock height={159} shape="card" />
          </div>
        </div>
        <SkeletonBlock height={155} shape="card" />
      </div>
    </SkeletonPage>
  )
}
