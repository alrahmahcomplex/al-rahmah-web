import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage, ToolsRow } from "@/components/kit"

import "../re-applications.css"

// Re-applications while it opens, in the page's own boxes (#510): the header,
// the Unreviewed and Reviewed pills, the table's card, then the count under it.
export default function Loading() {
  return (
    <SkeletonPage label="Loading re-applications…">
      <SkeletonHeader title={250} subtitle="min(26rem, 90%)" />
      <PageStack>
        <ToolsRow>
          <div className="kit-tools">
            <SkeletonBlock width={109} height={36} shape="pill" />
            <SkeletonBlock width={95} height={36} shape="pill" />
          </div>
        </ToolsRow>
        <PageStack>
          <SkeletonBlock height={260} shape="card" />
          {/* The count line sits 12px under the table, like the page's own .kit-lfoot. */}
          <SkeletonBlock width={180} height={18} className="kit-lfoot" />
        </PageStack>
      </PageStack>
    </SkeletonPage>
  )
}
