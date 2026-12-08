import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./audit.css"

// The filters: From, To, Who, Area, Record.
const FIELDS = ["au-f au-f-date", "au-f au-f-date", "au-f au-f-who", "au-f au-f-area", "au-f au-f-rec"]

// Audit while it opens, in the page's own boxes (#510): the title, the filter
// rows, then the table card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the audit…" className="au-page">
      <SkeletonHeader title={120} flush />
      <div className="au-filters">
        {FIELDS.map((cls, index) => (
          <div key={index} className={cls}>
            <SkeletonBlock height={44} shape="pill" />
          </div>
        ))}
        <div className="au-actions">
          <SkeletonBlock width={87} height={44} shape="pill" />
          <SkeletonBlock width={44} height={44} shape="pill" />
        </div>
      </div>
      <SkeletonBlock height={640} shape="card" />
    </SkeletonPage>
  )
}
