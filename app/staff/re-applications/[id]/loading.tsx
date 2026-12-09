import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../re-applications.css"

// One re-application while it opens, in the page's own boxes (#510): the
// trail and the student's name with the facts line and Mark reviewed, then
// the comparison's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the re-application…">
      <SkeletonHeader trail={200} title={240} subtitle="min(36rem, 100%)" actions={[128]} actionHeight={36} />
      <PageStack>
        <SkeletonBlock height={338} shape="card" />
      </PageStack>
    </SkeletonPage>
  )
}
