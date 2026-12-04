import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./register.css"

// Register students while it opens, in the page's own boxes (#510): Home, the
// header, then the task card in its centred column.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the registration form…" className="rs-page">
      <SkeletonBlock width={86} height={40} shape="pill" className="rs-skel-home" />
      <SkeletonHeader title={260} subtitle="min(36rem, 100%)" />
      <div className="kit-guided">
        <SkeletonBlock height={578} shape="card" />
      </div>
    </SkeletonPage>
  )
}
