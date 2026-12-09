import { Columns, PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./family.css"

// The Family page while it opens, in the page's own boxes (#510): Round Back
// and the family's name, then the students' cards beside the custodians and
// the fees.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the family…" className="fam-page">
      <SkeletonHeader back title={320} />
      <Columns className="fam-cols">
        <PageStack>
          <SkeletonBlock height={466} shape="card" />
          <SkeletonBlock height={400} shape="card" />
        </PageStack>
        <PageStack>
          <SkeletonBlock height={256} shape="card" />
          <SkeletonBlock height={254} shape="card" />
        </PageStack>
      </Columns>
    </SkeletonPage>
  )
}
