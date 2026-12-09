import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../fees.css"

// Fee schedule while it opens, in the page's own boxes (#510): the title, the
// card of enrollment years, then New schedule.
export default function Loading() {
  return (
    <SkeletonPage label="Loading fee schedules…">
      <SkeletonHeader title={220} />
      <PageStack>
        <SkeletonBlock height={178} shape="card" />
        <SkeletonBlock height={116} shape="card" />
      </PageStack>
    </SkeletonPage>
  )
}
