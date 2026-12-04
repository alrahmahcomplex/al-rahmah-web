import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../agents/agents.css"

// Promo codes while it opens, in the page's own boxes (#510): the heading with
// its line, then the codes' card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading Promo codes…" className="ag-page">
      <SkeletonHeader title={200} subtitle="min(28rem, 90%)" />
      <SkeletonBlock height={318} shape="card" />
    </SkeletonPage>
  )
}
