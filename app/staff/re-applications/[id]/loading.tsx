import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../re-applications.css"

// One re-application while it opens, in the page's own boxes (#510): the
// trail and the student's name with Mark reviewed, the key facts strip (as
// an agent's record draws it), then the comparison's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the re-application…">
      <SkeletonHeader trail={200} title={240} actions={[128]} actionHeight={36} />
      <PageStack>
        <SkeletonBlock height={84} shape="card" />
        <SkeletonBlock height={338} shape="card" />
      </PageStack>
    </SkeletonPage>
  )
}
