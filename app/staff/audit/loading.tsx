import { FilterBar, FilterBarActions, FilterField, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./audit.css"

// The filters: From, To, Who, Area, Record.
const FIELDS = ["date", "date", "narrow", "medium", "wide"] as const

// Audit while it opens, in the page's own boxes (#510): the title, the filter
// rows, then the table card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the audit…" className="au-page">
      <SkeletonHeader title={120} flush />
      <FilterBar as="div">
        {FIELDS.map((size, index) => (
          <FilterField key={index} size={size}>
            <SkeletonBlock height={44} shape="pill" />
          </FilterField>
        ))}
        <FilterBarActions>
          <SkeletonBlock width={87} height={44} shape="pill" />
          <SkeletonBlock width={44} height={44} shape="pill" />
        </FilterBarActions>
      </FilterBar>
      <SkeletonBlock height={640} shape="card" />
    </SkeletonPage>
  )
}
