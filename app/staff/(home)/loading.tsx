import { Bento, Columns, SkeletonBlock, SkeletonPage, StatColumn } from "@/components/kit"

import { ActivitySkeleton } from "../_home/activity-log"
import "../_home/home.css"

// Home while it opens (#323), in Home's own boxes so the blocks follow its
// layout at every width (#510): the date, the check-in bar beside Register
// students, the chart card beside the two stat cards, the three quick action
// tiles, then the Activity log's own loading card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading Home…" stack className="hm">
      <SkeletonBlock width={180} height={13} />
      <Columns fixedSide collapse="page" className="hm-top">
        <SkeletonBlock height={48} shape="pill" />
        <SkeletonBlock height={56} shape="pill" />
      </Columns>
      <Columns fixedSide stretch collapse="page" className="hm-body">
        <div className="hm-main">
          <SkeletonBlock height={423} shape="card" />
        </div>
        <StatColumn>
          <SkeletonBlock height={205} shape="card" />
          <SkeletonBlock height={205} shape="card" />
        </StatColumn>
      </Columns>
      <nav aria-hidden="true" className="hm-qa">
        <Bento columns={3}>
          <SkeletonBlock height={70} shape="card" />
          <SkeletonBlock height={70} shape="card" />
          <SkeletonBlock height={70} shape="card" />
        </Bento>
      </nav>
      <ActivitySkeleton />
    </SkeletonPage>
  )
}
