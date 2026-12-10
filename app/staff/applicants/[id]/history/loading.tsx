import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../lead.css"
import "./history.css"

// A lead's history while it opens, in the page's own boxes (#510): the round
// Back and the History heading, the student's name and number under it, then
// the card of entries.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the history…">
      <SkeletonHeader back title={130} subtitle={240} />
      <PageStack>
        <SkeletonBlock height={640} shape="card" className="kit-card-reading" />
      </PageStack>
    </SkeletonPage>
  )
}
