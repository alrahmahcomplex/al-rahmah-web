import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../agents/agents.css"

// WhatsApp groups while it opens, in the page's own boxes (#510): the heading
// with its two-line subtitle, the year picker, then the year's card with its
// saved link and the form.
export default function Loading() {
  return (
    <SkeletonPage label="Loading WhatsApp groups…" className="ag-page">
      <SkeletonHeader title={240} subtitle={["min(36rem, 100%)", "min(18rem, 60%)"]} />
      <SkeletonBlock width="min(384px, 100%)" height={44} shape="pill" />
      <SkeletonBlock height={470} shape="card" />
    </SkeletonPage>
  )
}
