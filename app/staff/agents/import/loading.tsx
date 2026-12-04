import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../agents.css"

// Import agents while it opens, in the page's own boxes (#510): the way back
// and the heading, the import's card, then earlier imports, each where the
// page puts it.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the agent import…" className="ag-page">
      <div className="ag-stack">
        <SkeletonBlock width={120} height={18} />
        <SkeletonHeader title={220} subtitle={["min(36rem, 100%)", "min(22rem, 60%)"]} />
      </div>
      <div className="ag-page">
        <SkeletonBlock height={363} shape="card" />
      </div>
      <SkeletonBlock height={324} shape="card" />
    </SkeletonPage>
  )
}
