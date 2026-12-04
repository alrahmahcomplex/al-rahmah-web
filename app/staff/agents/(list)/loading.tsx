import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../agents.css"

// The status filters: All, Active, Paused, Invited, and the rest of the row.
const FILTERS = [81, 90, 47, 75, 222, 207, 138, 171]

// Marketing Agents while it opens, in the page's own boxes (#510): the header
// with Import and Add agent, the access note, the standard discount, the
// search and its hint, the filters and their count, then the list's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading Marketing Agents…" className="ag-page">
      <SkeletonHeader title={260} actions={[170, 120]} />
      <SkeletonBlock height={67} shape="card" />
      <SkeletonBlock height={67} shape="card" />
      <div className="ag-stack">
        <div className="ag-search">
          <SkeletonBlock height={44} shape="pill" />
          <SkeletonBlock width={300} height={18} className="ag-hint max-w-full" />
        </div>
        <div className="kit-tools ag-filters">
          {FILTERS.map((width, index) => (
            <SkeletonBlock key={index} width={width} height={36} shape="pill" />
          ))}
        </div>
        <SkeletonBlock width={320} height={21} className="max-w-full" />
      </div>
      <div className="ag-stack">
        <SkeletonBlock width={260} height={21} className="max-w-full" />
        <SkeletonBlock height={346} shape="card" />
      </div>
    </SkeletonPage>
  )
}
